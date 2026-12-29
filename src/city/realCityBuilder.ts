import * as THREE from 'three';
import {
  OsmCompactDataset,
  RealCustomerHouse,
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
  buildingsNearCorridor: number;
  spawnNearestBldgDist: number;
  updateCulling: (px: number, pz: number, maxDist?: number, shadowDist?: number) => void;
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
    // Subtle aggregate grain (neutral warm-gray charcoal — no navy tint)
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

function createFacadeWindowTexture(baseHex: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Base plaster wall (1 tile = 1 floor height ~3.0m x ~4.2m wide)
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 128, 128);

    // Subtle plaster texture speckle
    ctx.fillStyle = 'rgba(0,0,0,0.035)';
    for (let i = 0; i < 300; i++) {
      const x = (i * 53) % 128;
      const y = (i * 37) % 128;
      ctx.fillRect(x, y, 3, 2);
    }

    // Discrete neutral cornice/floor band (no red stripes)
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, 128, 7);
    ctx.fillStyle = 'rgba(15,23,42,0.08)';
    ctx.fillRect(0, 122, 128, 6);

    // Two realistic recessed Brazilian residential windows per 4.2m bay
    const drawWindow = (wx: number, wy: number, ww: number, wh: number) => {
      // Frame
      ctx.fillStyle = '#d6d3d1';
      ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      // Dark interior glass with subtle sky reflection
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#334155');
      grad.addColorStop(0.55, '#1e293b');
      grad.addColorStop(1, '#263449');
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);
      // Subtle diagonal reflection sheen
      ctx.fillStyle = 'rgba(226,232,240,0.16)';
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + ww * 0.48, wy);
      ctx.lineTo(wx, wy + wh * 0.72);
      ctx.closePath();
      ctx.fill();
      // Center mullion
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(wx + ww * 0.5 - 1.2, wy, 2.4, wh);
      ctx.fillRect(wx, wy + wh * 0.55, ww, 2);
      // Sill
      ctx.fillStyle = '#a8a29e';
      ctx.fillRect(wx - 4, wy + wh + 2, ww + 8, 4);
    };

    drawWindow(16, 36, 34, 44);
    drawWindow(78, 36, 34, 44);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 2;
  return tex;
}

/**
 * Builds the optimized Vista Alegre 3D scene:
 * - Grounded buildings (baseY = -0.05) with exact OSM polygons and procedural window facades (~7 draw calls).
 * - Neutral charcoal asphalt roads, sidewalks, intersection miter discs, and zero z-fighting.
 * - Real-scale rounded urban trees & depot props strictly outside ALL road corridors + sidewalks.
 */
export function buildRealCityScene(
  dataset: OsmCompactDataset,
  roadGraph: RealRoadGraph,
  collisionSystem: RealCityCollisionSystem,
): BuiltRealCityScene {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'RealCity_VistaAlegre';

  const roadsGroup = new THREE.Group();
  roadsGroup.name = 'RealRoads';
  rootGroup.add(roadsGroup);

  const buildingsGroup = new THREE.Group();
  buildingsGroup.name = 'RealBuildings';
  rootGroup.add(buildingsGroup);

  const areasGroup = new THREE.Group();
  areasGroup.name = 'RealAreas';
  rootGroup.add(areasGroup);

  // Helper: validate that (x, z) is outside ALL vehicle road corridors + sidewalk + extraMargin
  const vehicleSegments = roadGraph.segments.filter(
    (s) => s.type !== 'footway' && s.type !== 'steps' && s.type !== 'path',
  );
  const isClearOfAllRoads = (px: number, pz: number, extraMargin = 1.6): boolean => {
    for (let i = 0; i < vehicleSegments.length; i++) {
      const s = vehicleSegments[i];
      const sw = s.width >= 9 ? 1.6 : 1.25;
      const minDist = s.width * 0.5 + sw + extraMargin;
      if (
        px < Math.min(s.x1, s.x2) - minDist ||
        px > Math.max(s.x1, s.x2) + minDist ||
        pz < Math.min(s.z1, s.z2) - minDist ||
        pz > Math.max(s.z1, s.z2) + minDist
      ) {
        continue;
      }
      if (pointToSegDist(px, pz, s.x1, s.z1, s.x2, s.z2) < minDist) {
        return false;
      }
    }
    return true;
  };

  // --- 1. MERGED ROADS, INTERSECTION MITER DISCS, SIDEWALKS & BRIDGES ---
  const asphaltPositions: number[] = [];
  const asphaltNormals: number[] = [];
  const asphaltUvs: number[] = [];
  const asphaltIndices: number[] = [];

  const sidewalkPositions: number[] = [];
  const sidewalkNormals: number[] = [];
  const sidewalkIndices: number[] = [];

  const markingPositions: number[] = [];
  const markingNormals: number[] = [];
  const markingIndices: number[] = [];

  const bridgePositions: number[] = [];
  const bridgeIndices: number[] = [];

  // Precompute max width at each node so intersection discs smoothly miter all angles
  const nodeMaxWidth = new Map<string, { x: number; z: number; maxW: number; deg: number; isBridge: boolean }>();
  const registerNodeW = (x: number, z: number, width: number, isBridge: boolean) => {
    const k = `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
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
    if (seg.isBridge) return 0.34;
    if (seg.width >= 11) return 0.088;
    if (seg.width >= 8.5) return 0.082;
    if (seg.type === 'service' || seg.type === 'living_street') return 0.072;
    return 0.077;
  };

  vehicleSegments.forEach((seg) => {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.35) return;

    registerNodeW(seg.x1, seg.z1, seg.width, Boolean(seg.isBridge));
    registerNodeW(seg.x2, seg.z2, seg.width, Boolean(seg.isBridge));

    const nx = -dz / len;
    const nz = dx / len;
    const halfW = seg.width * 0.5;
    const swWidth = seg.width >= 9 ? 1.5 : 1.15;
    const sidewalkHalfW = halfW + swWidth;

    const cy = classYOffset(seg);
    const baseIdx = asphaltPositions.length / 3;
    const vMax = len / 5.0;

    asphaltPositions.push(
      seg.x1 - nx * halfW, cy, seg.z1 - nz * halfW,
      seg.x1 + nx * halfW, cy, seg.z1 + nz * halfW,
      seg.x2 - nx * halfW, cy, seg.z2 - nz * halfW,
      seg.x2 + nx * halfW, cy, seg.z2 + nz * halfW,
    );
    asphaltNormals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    asphaltUvs.push(0, 0, 1, 0, 0, vMax, 1, vMax);
    asphaltIndices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx + 1, baseIdx + 3, baseIdx + 2);

    // Sidewalk bed underneath (single unified height eliminates jagged overlapping skirts!)
    const sBase = sidewalkPositions.length / 3;
    const sy = seg.isBridge ? 0.30 : 0.032;
    sidewalkPositions.push(
      seg.x1 - nx * sidewalkHalfW, sy, seg.z1 - nz * sidewalkHalfW,
      seg.x1 + nx * sidewalkHalfW, sy, seg.z1 + nz * sidewalkHalfW,
      seg.x2 - nx * sidewalkHalfW, sy, seg.z2 - nz * sidewalkHalfW,
      seg.x2 + nx * sidewalkHalfW, sy, seg.z2 + nz * sidewalkHalfW,
    );
    sidewalkNormals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    sidewalkIndices.push(sBase, sBase + 1, sBase + 2, sBase + 1, sBase + 3, sBase + 2);

    // Dashed yellow centerline ONLY on wide avenues (>= 10.5m) & inset away from intersections
    if (seg.width >= 10.5 && len >= 14) {
      const inset = Math.min(5.0, len * 0.22);
      const startT = inset / len;
      const endT = 1 - inset / len;
      const usableLen = (endT - startT) * len;
      const dashLen = 3.2;
      const gapLen = 3.8;
      const period = dashLen + gapLen;
      const count = Math.floor(usableLen / period);
      const my = cy + 0.016;
      const mxHalf = 0.09;

      for (let d = 0; d < count; d++) {
        const d0 = inset + d * period;
        const d1 = Math.min(len - inset, d0 + dashLen);
        if (d1 - d0 < 1.0) continue;
        const t0 = d0 / len;
        const t1 = d1 / len;
        const ax = seg.x1 + dx * t0;
        const az = seg.z1 + dz * t0;
        const bx = seg.x1 + dx * t1;
        const bz = seg.z1 + dz * t1;

        const mBase = markingPositions.length / 3;
        markingPositions.push(
          ax - nx * mxHalf, my, az - nz * mxHalf,
          ax + nx * mxHalf, my, az + nz * mxHalf,
          bx - nx * mxHalf, my, bz - nz * mxHalf,
          bx + nx * mxHalf, my, bz + nz * mxHalf,
        );
        markingNormals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        markingIndices.push(mBase, mBase + 1, mBase + 2, mBase + 1, mBase + 3, mBase + 2);
      }
    }

    // Concrete side barriers on bridges
    if (seg.isBridge) {
      const bBase = bridgePositions.length / 3;
      const yBottom = 0.0;
      const yTop = 1.05;
      bridgePositions.push(
        seg.x1 - nx * halfW, yBottom, seg.z1 - nz * halfW,
        seg.x2 - nx * halfW, yBottom, seg.z2 - nz * halfW,
        seg.x1 - nx * halfW, yTop, seg.z1 - nz * halfW,
        seg.x2 - nx * halfW, yTop, seg.z2 - nz * halfW,
        seg.x1 + nx * halfW, yBottom, seg.z1 + nz * halfW,
        seg.x2 + nx * halfW, yBottom, seg.z2 + nz * halfW,
        seg.x1 + nx * halfW, yTop, seg.z1 + nz * halfW,
        seg.x2 + nx * halfW, yTop, seg.z2 + nz * halfW,
      );
      bridgeIndices.push(
        bBase, bBase + 1, bBase + 2, bBase + 1, bBase + 3, bBase + 2,
        bBase + 4, bBase + 5, bBase + 6, bBase + 5, bBase + 7, bBase + 6,
      );
    }
  });

  // Smooth circular intersection miter discs ONLY at real junctions (deg >= 3), capped radius <= 4.8m
  const DISC_SIDES = 16;
  nodeMaxWidth.forEach((info) => {
    if (info.deg < 3) return;
    const r = Math.min(info.maxW * 0.5, 4.8);
    const swR = r + 1.25;
    const ay = info.isBridge ? 0.342 : 0.089;
    const sy = info.isBridge ? 0.302 : 0.033;

    const aCenter = asphaltPositions.length / 3;
    asphaltPositions.push(info.x, ay, info.z);
    asphaltNormals.push(0, 1, 0);
    asphaltUvs.push(0.5, 0.5);
    for (let k = 0; k < DISC_SIDES; k++) {
      const ang = (k / DISC_SIDES) * Math.PI * 2;
      asphaltPositions.push(info.x + Math.cos(ang) * r, ay, info.z + Math.sin(ang) * r);
      asphaltNormals.push(0, 1, 0);
      asphaltUvs.push(0.5 + Math.cos(ang) * 0.5, 0.5 + Math.sin(ang) * 0.5);
    }
    for (let k = 0; k < DISC_SIDES; k++) {
      const next = (k + 1) % DISC_SIDES;
      // Upward-facing winding in Three.js (+Y normal)
      asphaltIndices.push(aCenter, aCenter + 1 + next, aCenter + 1 + k);
    }

    const sCenter = sidewalkPositions.length / 3;
    sidewalkPositions.push(info.x, sy, info.z);
    sidewalkNormals.push(0, 1, 0);
    for (let k = 0; k < DISC_SIDES; k++) {
      const ang = (k / DISC_SIDES) * Math.PI * 2;
      sidewalkPositions.push(info.x + Math.cos(ang) * swR, sy, info.z + Math.sin(ang) * swR);
      sidewalkNormals.push(0, 1, 0);
    }
    for (let k = 0; k < DISC_SIDES; k++) {
      const next = (k + 1) % DISC_SIDES;
      sidewalkIndices.push(sCenter, sCenter + 1 + next, sCenter + 1 + k);
    }
  });

  if (sidewalkPositions.length > 0) {
    const swGeo = new THREE.BufferGeometry();
    swGeo.setAttribute('position', new THREE.Float32BufferAttribute(sidewalkPositions, 3));
    swGeo.setAttribute('normal', new THREE.Float32BufferAttribute(sidewalkNormals, 3));
    swGeo.setIndex(sidewalkIndices);
    const swMat = new THREE.MeshStandardMaterial({
      color: 0xb8bcc2,
      roughness: 0.92,
      metalness: 0.01,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const swMesh = new THREE.Mesh(swGeo, swMat);
    swMesh.receiveShadow = true;
    roadsGroup.add(swMesh);
  }

  const asphaltGeo = new THREE.BufferGeometry();
  asphaltGeo.setAttribute('position', new THREE.Float32BufferAttribute(asphaltPositions, 3));
  asphaltGeo.setAttribute('normal', new THREE.Float32BufferAttribute(asphaltNormals, 3));
  asphaltGeo.setAttribute('uv', new THREE.Float32BufferAttribute(asphaltUvs, 2));
  asphaltGeo.setIndex(asphaltIndices);

  const asphaltTex = createAsphaltTexture();
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    color: 0xffffff,
    roughness: 0.91,
    metalness: 0.02,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = true;
  roadsGroup.add(asphaltMesh);

  if (markingPositions.length > 0) {
    const markGeo = new THREE.BufferGeometry();
    markGeo.setAttribute('position', new THREE.Float32BufferAttribute(markingPositions, 3));
    markGeo.setAttribute('normal', new THREE.Float32BufferAttribute(markingNormals, 3));
    markGeo.setIndex(markingIndices);
    const markMat = new THREE.MeshBasicMaterial({
      color: 0xedd264,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    roadsGroup.add(new THREE.Mesh(markGeo, markMat));
  }

  if (bridgePositions.length > 0) {
    const bridgeGeo = new THREE.BufferGeometry();
    bridgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(bridgePositions, 3));
    bridgeGeo.setIndex(bridgeIndices);
    bridgeGeo.computeVertexNormals();
    const bridgeMat = new THREE.MeshStandardMaterial({
      color: 0xc8cdd4,
      roughness: 0.72,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    roadsGroup.add(new THREE.Mesh(bridgeGeo, bridgeMat));
  }

  // --- 2. MERGED REAL OSM WATERWAYS & PARK/PITCH AREAS ---
  const waterPositions: number[] = [];
  const waterIndices: number[] = [];
  const parkPositions: number[] = [];
  const parkIndices: number[] = [];

  dataset.areas.forEach((area) => {
    const kind = area[0];
    const pts = area[2];
    if (pts.length < 3) return;

    if (kind === 'river') {
      const halfW = 14.0;
      const bBase = waterPositions.length / 3;
      let addedPairs = 0;
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i][0];
        const z = pts[i][1];
        if (x < -720 || x > 720 || z < -720 || z > 720) continue;

        let nx = 0;
        let nz = 1;
        if (i < pts.length - 1) {
          const dx = pts[i + 1][0] - x;
          const dz = pts[i + 1][1] - z;
          const len = Math.hypot(dx, dz) || 1;
          nx = -dz / len;
          nz = dx / len;
        }
        const y = -0.02;
        waterPositions.push(
          x - nx * halfW, y, z - nz * halfW,
          x + nx * halfW, y, z + nz * halfW,
        );
        addedPairs++;
      }
      for (let i = 0; i < addedPairs - 1; i++) {
        const v = bBase + i * 2;
        waterIndices.push(v, v + 1, v + 2);
        waterIndices.push(v + 1, v + 3, v + 2);
      }
    } else {
      let cx = 0;
      let cz = 0;
      for (let i = 0; i < pts.length; i++) {
        cx += pts[i][0];
        cz += pts[i][1];
      }
      cx /= pts.length;
      cz /= pts.length;
      if (cx < -640 || cx > 640 || cz < -640 || cz > 640) return;

      const pBase = parkPositions.length / 3;
      const cy = 0.015;
      parkPositions.push(cx, cy, cz);
      for (let i = 0; i < pts.length; i++) {
        parkPositions.push(pts[i][0], cy, pts[i][1]);
      }
      for (let i = 1; i < pts.length; i++) {
        parkIndices.push(pBase, pBase + i, pBase + i + 1);
      }
      parkIndices.push(pBase, pBase + pts.length, pBase + 1);
    }
  });

  if (waterPositions.length > 0) {
    const waterGeo = new THREE.BufferGeometry();
    waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(waterPositions, 3));
    waterGeo.setIndex(waterIndices);
    waterGeo.computeVertexNormals();
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.22,
      metalness: 0.25,
      side: THREE.DoubleSide,
    });
    areasGroup.add(new THREE.Mesh(waterGeo, waterMat));
  }

  if (parkPositions.length > 0) {
    const parkGeo = new THREE.BufferGeometry();
    parkGeo.setAttribute('position', new THREE.Float32BufferAttribute(parkPositions, 3));
    parkGeo.setIndex(parkIndices);
    parkGeo.computeVertexNormals();
    const parkMat = new THREE.MeshStandardMaterial({
      color: 0x4d7c3f,
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    areasGroup.add(new THREE.Mesh(parkGeo, parkMat));
  }

  // --- 3. CHUNKED MERGED BUILDINGS (1 single vertex-colored wall mesh per chunk + 1 global roof mesh!) ---
  const PALETTE_COLORS = [
    new THREE.Color(0xe8e4dc), // warm off-white plaster
    new THREE.Color(0xe6d8be), // beige stucco
    new THREE.Color(0xdfd3c3), // sand
    new THREE.Color(0xd5dde2), // pale cool gray
    new THREE.Color(0xdce2d5), // muted sage
    new THREE.Color(0xe6cfc6), // soft peach stucco
  ];
  const ROOF_COLORS = [
    new THREE.Color(0x8b4c2d), // clay terracotta
    new THREE.Color(0x7c462b), // weathered tile
    new THREE.Color(0x935334), // warm brick tile
    new THREE.Color(0x7a5444), // muted brown slab
  ];
  const CHUNK_SIZE = 120;

  // Single neutral plaster/window texture modulated by vertexColors => 1 material & 1 draw call per chunk!
  const sharedWallMaterial = new THREE.MeshStandardMaterial({
    map: createFacadeWindowTexture('#f4f4f2', '#dcdbd6'),
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.02,
    side: THREE.FrontSide,
  });

  const roofMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
    side: THREE.FrontSide,
  });

  interface ChunkBuffers {
    cx: number;
    cz: number;
    wallPos: number[];
    wallNorm: number[];
    wallUv: number[];
    wallCol: number[];
    wallIdx: number[];
  }
  const chunkMap = new Map<string, ChunkBuffers>();
  const globalRoofPos: number[] = [];
  const globalRoofNorm: number[] = [];
  const globalRoofCol: number[] = [];
  const globalRoofIdx: number[] = [];

  const getChunk = (gx: number, gz: number): ChunkBuffers => {
    const k = `${gx}_${gz}`;
    let cb = chunkMap.get(k);
    if (!cb) {
      cb = {
        cx: (gx + 0.5) * CHUNK_SIZE,
        cz: (gz + 0.5) * CHUNK_SIZE,
        wallPos: [],
        wallNorm: [],
        wallUv: [],
        wallCol: [],
        wallIdx: [],
      };
      chunkMap.set(k, cb);
    }
    return cb;
  };

  const validBuildings = collisionSystem.validBuildings;

  validBuildings.forEach((b, bIdx) => {
    const gx = Math.floor(b.centerX / CHUNK_SIZE);
    const gz = Math.floor(b.centerZ / CHUNK_SIZE);
    const cb = getChunk(gx, gz);
    const wallCol = PALETTE_COLORS[bIdx % PALETTE_COLORS.length];
    const roofCol = ROOF_COLORS[bIdx % ROOF_COLORS.length];

    const pts = b.points;
    if (pts.length < 3) return;
    // Normalize winding CCW in (x, z) math plane (with +Z down in top-down view)
    const contourPts = signedArea2D(pts) < 0 ? [...pts].reverse() : pts;
    const edgeCount = contourPts.length;
    // Anchored firmly below y=0 (-0.08) so ZERO floating gap or plinth skirt ever appears
    const baseY = -0.08;
    const topY = b.height;
    const vFloors = Math.max(1, topY / 3.0);

    for (let i = 0; i < edgeCount; i++) {
      const p1 = contourPts[i];
      const p2 = contourPts[(i + 1) % edgeCount];
      const dx = p2[0] - p1[0];
      const dz = p2[1] - p1[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.12) continue;

      // Outward normal for CCW contour in Three.js XZ plane
      const nx = dz / len;
      const nz = -dx / len;
      const uLen = Math.max(0.5, len / 4.2);

      const vBase = cb.wallPos.length / 3;
      cb.wallPos.push(
        p1[0], baseY, p1[1],
        p2[0], baseY, p2[1],
        p1[0], topY,  p1[1],
        p2[0], topY,  p2[1],
      );
      cb.wallNorm.push(
        nx, 0, nz,
        nx, 0, nz,
        nx, 0, nz,
        nx, 0, nz,
      );
      cb.wallUv.push(
        0, 0,
        uLen, 0,
        0, vFloors,
        uLen, vFloors,
      );
      for (let v = 0; v < 4; v++) {
        cb.wallCol.push(wallCol.r, wallCol.g, wallCol.b);
      }
      // Outward-facing FrontSide winding: (vBase, vBase+2, vBase+1) and (vBase+1, vBase+2, vBase+3)
      cb.wallIdx.push(
        vBase, vBase + 2, vBase + 1,
        vBase + 1, vBase + 2, vBase + 3,
      );
    }

    // Roof strictly capped flush inside exact OSM polygon, upward +Y FrontSide winding (1 merged draw call globally!)
    const contour = contourPts.map((p) => new THREE.Vector2(p[0], p[1]));
    const triangles = THREE.ShapeUtils.triangulateShape(contour, []);
    if (triangles.length > 0) {
      const rBase = globalRoofPos.length / 3;
      const ry = topY + 0.01;
      for (let i = 0; i < edgeCount; i++) {
        globalRoofPos.push(contourPts[i][0], ry, contourPts[i][1]);
        globalRoofNorm.push(0, 1, 0);
        globalRoofCol.push(roofCol.r, roofCol.g, roofCol.b);
      }
      for (let t = 0; t < triangles.length; t++) {
        const tri = triangles[t];
        if (tri[0] < edgeCount && tri[1] < edgeCount && tri[2] < edgeCount) {
          globalRoofIdx.push(rBase + tri[0], rBase + tri[2], rBase + tri[1]);
        }
      }
    }
  });

  if (globalRoofPos.length > 0) {
    const roofGeo = new THREE.BufferGeometry();
    roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(globalRoofPos, 3));
    roofGeo.setAttribute('normal', new THREE.Float32BufferAttribute(globalRoofNorm, 3));
    roofGeo.setAttribute('color', new THREE.Float32BufferAttribute(globalRoofCol, 3));
    roofGeo.setIndex(globalRoofIdx);
    roofGeo.computeBoundingSphere();
    const globalRoofMesh = new THREE.Mesh(roofGeo, roofMaterial);
    globalRoofMesh.castShadow = false;
    globalRoofMesh.receiveShadow = true;
    buildingsGroup.add(globalRoofMesh);
  }

  interface BuildingChunkRef {
    group: THREE.Group;
    wallMeshes: THREE.Mesh[];
    cx: number;
    cz: number;
  }
  const buildingChunks: BuildingChunkRef[] = [];

  chunkMap.forEach((cb) => {
    if (cb.wallPos.length === 0) return;
    const group = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(cb.wallPos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(cb.wallNorm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(cb.wallUv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cb.wallCol, 3));
    geo.setIndex(cb.wallIdx);
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, sharedWallMaterial);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);

    buildingsGroup.add(group);
    buildingChunks.push({ group, wallMeshes: [mesh], cx: cb.cx, cz: cb.cz });
  });

  // --- 4. URBAN TREES (Realistic rounded canopies, STRICTLY outside ALL roads + sidewalks + buildings!) ---
  const treePositions: [number, number][] = [];
  let relocatedPropsCount = 0;

  const tryAddTree = (tx: number, tz: number) => {
    if (Math.abs(tx) > 540 || Math.abs(tz) > 540) return;
    if (!isClearOfAllRoads(tx, tz, 2.2) || collisionSystem.checkCircle(tx, tz, 1.8)) {
      relocatedPropsCount++;
      return;
    }
    for (let i = 0; i < treePositions.length; i++) {
      if (Math.hypot(treePositions[i][0] - tx, treePositions[i][1] - tz) < 8.0) return;
    }
    treePositions.push([Number(tx.toFixed(1)), Number(tz.toFixed(1))]);
  };

  // Real OSM tree nodes & park interiors first
  (dataset.trees ?? []).forEach(([x, z]) => tryAddTree(x, z));
  dataset.areas
    .filter((a) => a[0] === 'park' || a[0] === 'wood' || a[0] === 'scrub')
    .forEach((a) => {
      for (let i = 0; i < a[2].length; i += 2) {
        tryAddTree(a[2][i][0], a[2][i][1]);
      }
    });

  // Modest greenery placed cleanly beside wide avenues (outside road + sidewalk + 2.4m setback)
  roadGraph.mainSegments
    .filter((s) => s.width >= 10 && s.length >= 24)
    .forEach((s, idx) => {
      if (idx % 4 !== 0) return;
      const dx = s.x2 - s.x1;
      const dz = s.z2 - s.z1;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const offset = s.width * 0.5 + 4.2;
      const mx = (s.x1 + s.x2) * 0.5;
      const mz = (s.z1 + s.z2) * 0.5;
      tryAddTree(mx + nx * offset, mz + nz * offset);
    });

  const treeCount = Math.max(1, treePositions.length);
  const treeTrunkNonIdx = new THREE.CylinderGeometry(0.11, 0.18, 2.25, 7).toNonIndexed();
  treeTrunkNonIdx.translate(0, 1.12, 0);
  // Smooth rounded multi-lobe canopy (eliminates blocky low-poly square/rock silhouettes)
  const treeCrownLowerNonIdx = new THREE.SphereGeometry(1.12, 12, 9).toNonIndexed();
  treeCrownLowerNonIdx.scale(1.06, 0.80, 1.06);
  treeCrownLowerNonIdx.translate(0, 2.75, 0);
  const treeCrownUpperNonIdx = new THREE.SphereGeometry(0.76, 10, 7).toNonIndexed();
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
    treeColors[i * 3] = 0.20;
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

  const treeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.01,
  });

  const treesMesh = new THREE.InstancedMesh(combinedTreeGeo, treeMat, treeCount);
  treesMesh.castShadow = false;
  treesMesh.receiveShadow = true;
  const dummy = new THREE.Object3D();

  if (treePositions.length === 0) {
    dummy.position.set(0, -100, 0);
    dummy.scale.setScalar(0.01);
    dummy.updateMatrix();
    treesMesh.setMatrixAt(0, dummy.matrix);
  } else {
    for (let i = 0; i < treePositions.length; i++) {
      const [tx, tz] = treePositions[i];
      dummy.position.set(tx, 0, tz);
      const scale = 0.78 + ((i * 17) % 8) * 0.05;
      dummy.scale.set(scale, scale, scale);
      dummy.rotation.y = ((i * 73) % 360) * (Math.PI / 180);
      dummy.updateMatrix();
      treesMesh.setMatrixAt(i, dummy.matrix);
    }
  }
  treesMesh.instanceMatrix.needsUpdate = true;
  treesMesh.computeBoundingSphere();
  rootGroup.add(treesMesh);

  // --- 5. DEPÓSITO SÃO JORGE (VISTA ALEGRE) & VALIDATED SPAWN (>= 40m clear ahead!) ---
  const clearSpawn = roadGraph.findClearRoadSpawn(1.7, 3.0, (x, z, r) => {
    if (collisionSystem.checkCircle(x, z, r)) return true;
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

  // Subtle discrete depot floor marker (radius 1.4..1.72m — NOT a giant glowing disc)
  const depotMarkerGroup = new THREE.Group();
  depotMarkerGroup.position.set(depotPos.x, 0.11, depotPos.z);

  const bayRing = new THREE.Mesh(
    new THREE.RingGeometry(1.38, 1.72, 28),
    new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  bayRing.rotation.x = -Math.PI / 2;
  depotMarkerGroup.add(bayRing);

  // Compact depot sign post placed strictly off the road & sidewalk (only if verified clear!)
  const rightX = Math.cos(depotPos.yaw);
  const rightZ = -Math.sin(depotPos.yaw);
  const candDist = clearSpawn.width * 0.5 + 2.4;
  for (const side of [1, -1]) {
    const tx = depotPos.x + rightX * candDist * side;
    const tz = depotPos.z + rightZ * candDist * side;
    if (isClearOfAllRoads(tx, tz, 0.5) && !collisionSystem.checkCircle(tx, tz, 0.9)) {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.08, 2.3, 6),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.4 }),
      );
      pole.position.set(tx - depotPos.x, 1.15, tz - depotPos.z);
      depotMarkerGroup.add(pole);

      const plaque = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.42, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45 }),
      );
      plaque.position.set(tx - depotPos.x, 2.35, tz - depotPos.z);
      plaque.rotation.y = depotPos.yaw;
      depotMarkerGroup.add(plaque);
      break;
    } else {
      relocatedPropsCount++;
    }
  }
  rootGroup.add(depotMarkerGroup);

  // --- 6. REAL POIs SNAPPED ONTO REAL MAIN-COMPONENT ROADS ---
  const findNearestMainPoint = (pattern: string, fallbackX: number, fallbackZ: number) => {
    const seg = roadGraph.mainSegments.find(
      (s) =>
        s.name.toLowerCase().includes(pattern.toLowerCase()) &&
        Math.abs(s.x1) < 480 &&
        Math.abs(s.z1) < 480,
    );
    if (seg) {
      return { x: Number(((seg.x1 + seg.x2) * 0.5).toFixed(1)), z: Number(((seg.z1 + seg.z2) * 0.5).toFixed(1)) };
    }
    const n = roadGraph.getNearestNode(fallbackX, fallbackZ, true);
    return n ? { x: n.x, z: n.z } : { x: fallbackX, z: fallbackZ };
  };

  const gasPt = findNearestMainPoint('Beira Rio', -120, 320);
  const workshopPt = findNearestMainPoint('São Pedro', 320, -180);
  const wholesalePt = findNearestMainPoint('Tancredo Neves', -140, -160);

  const realPois: WorldPOI[] = [
    {
      id: 'poi_depot',
      type: 'depot',
      name: 'Depósito São Jorge (Vista Alegre)',
      district: 'centro',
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
      name: 'Atacadão do Gás',
      district: 'jardim',
      x: wholesalePt.x,
      z: wholesalePt.z,
      radius: 13,
    },
  ];

  [
    { pt: gasPt, color: 0x22c55e },
    { pt: workshopPt, color: 0xeab308 },
    { pt: wholesalePt, color: 0x3b82f6 },
  ].forEach(({ pt, color }) => {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.85, 24),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pt.x, 0.11, pt.z);
    rootGroup.add(ring);
  });

  // --- 7. REAL CUSTOMER DELIVERY HOUSES (Road-projected & Dijkstra reachable!) ---
  const depotNode = roadGraph.getNearestNode(depotPos.x, depotPos.z, true);
  const candidateBuildings = validBuildings.filter((b) => {
    if (Math.abs(b.centerX) > 480 || Math.abs(b.centerZ) > 480) return false;
    const proj = roadGraph.projectToNearestSegment(b.centerX, b.centerZ, true);
    if (!proj) return false;
    return proj.dist >= 6 && proj.dist <= 30;
  });

  const sampledCandidates = candidateSample(candidateBuildings, 64);
  const customers: RealCustomerHouse[] = [];

  sampledCandidates.forEach((b, idx) => {
    const proj = roadGraph.projectToNearestSegment(b.centerX, b.centerZ, true);
    if (!proj || !depotNode) return;
    const nearestNode = roadGraph.nodesMap.get(proj.startNodeId);
    if (!nearestNode) return;

    const routeCheck = roadGraph.findPath(depotNode.id, nearestNode.id);
    if (routeCheck.length === 0) return;

    const streetName =
      b.addrStreet ||
      proj.seg.name ||
      roadGraph.getStreetNameAt(proj.px, proj.pz) ||
      depotPos.streetName;
    const clientName = `${CLIENT_FIRST_NAMES[customers.length % CLIENT_FIRST_NAMES.length]}`;
    const doorNumber = b.doorNumber;

    // Place drop point cleanly on the road edge / curb directly aligned with the route centerline
    const dropX = proj.px;
    const dropZ = proj.pz;
    if (collisionSystem.checkCircle(dropX, dropZ, 1.5)) return;

    let district: RealCustomerHouse['district'] = 'centro';
    if (b.centerZ > 180) district = 'vila_nova';
    else if (b.centerX < -180) district = 'morro';
    else if (b.centerX > 180) district = 'industrial';
    else if (b.centerZ < -180) district = 'jardim';

    customers.push({
      id: `real_cust_${idx}`,
      buildingId: b.id,
      clientName,
      streetName,
      doorNumber,
      address: `${streetName}, ${doorNumber}`,
      district,
      dropX: Number(dropX.toFixed(2)),
      dropZ: Number(dropZ.toFixed(2)),
      accessNodeId: nearestNode.id,
    });
  });

  const corridorDiag = collisionSystem.measureCorridorDiagnostics(
    roadGraph.segments,
    spawnPos.x,
    spawnPos.z,
    2.0,
  );
  console.log(
    `[RealCityDiagnostics] buildings=${validBuildings.length} removed=${collisionSystem.removedOverlapsCount} nearCorridor(<2m)=${corridorDiag.buildingsNearCorridor} spawnNearestBldg=${corridorDiag.spawnNearestBldgDist}m chunks=${buildingChunks.length} trees=${treePositions.length} relocatedProps=${relocatedPropsCount}`,
  );

  let visibleChunks = buildingChunks.length;
  const updateCulling = (px: number, pz: number, maxDist = 250, shadowDist = 52) => {
    let vis = 0;
    const maxDSq = (maxDist + CHUNK_SIZE * 0.72) ** 2;
    const shDSq = (shadowDist + CHUNK_SIZE * 0.45) ** 2;
    for (let i = 0; i < buildingChunks.length; i++) {
      const ch = buildingChunks[i];
      const dx = ch.cx - px;
      const dz = ch.cz - pz;
      const dSq = dx * dx + dz * dz;
      const show = dSq <= maxDSq;
      ch.group.visible = show;
      if (show) {
        vis++;
        const cast = dSq <= shDSq;
        for (let m = 0; m < ch.wallMeshes.length; m++) {
          ch.wallMeshes[m].castShadow = cast;
        }
      }
    }
    visibleChunks = vis;
    builtSceneRef.visibleChunks = vis;
  };

  const drawCallsEstimate = buildingChunks.length + 5 + (waterPositions.length > 0 ? 1 : 0) + (parkPositions.length > 0 ? 1 : 0) + 1 + 4;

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
    totalChunks: buildingChunks.length,
    buildingsNearCorridor: corridorDiag.buildingsNearCorridor,
    spawnNearestBldgDist: corridorDiag.spawnNearestBldgDist,
    updateCulling,
  };
  updateCulling(spawnPos.x, spawnPos.z, 250, 52);
  return builtSceneRef;
}

function candidateSample<T>(arr: T[], maxCount: number): T[] {
  if (arr.length <= maxCount) return arr;
  const step = Math.floor(arr.length / maxCount);
  const result: T[] = [];
  for (let i = 0; i < arr.length && result.length < maxCount; i += step) {
    result.push(arr[i]);
  }
  return result;
}
