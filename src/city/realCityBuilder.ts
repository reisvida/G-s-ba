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
  customers: RealCustomerHouse[];
  reachableCustomersCount: number;
  totalCandidateCustomersCount: number;
  depotPos: { x: number; z: number; yaw: number; streetName: string };
  spawnPos: { x: number; z: number; yaw: number; streetName: string };
  realPois: WorldPOI[];
  drawCallsEstimate: number;
}

const CLIENT_FIRST_NAMES = [
  'Dona Maria', 'Seu Jorge', 'Dona Lurdes', 'Seu Antônio', 'Dona Fátima',
  'Seu Carlos', 'Dona Tereza', 'Seu Sebastião', 'Dona Aparecida', 'Seu Manoel',
  'Padaria Pão Dourado', 'Mercado Vista Alegre', 'Restaurante Central', 'Oficina do Beto',
];

function computeYawAlongNearestSegment(roadGraph: RealRoadGraph, x: number, z: number): number {
  let bestDist = Infinity;
  let bestYaw = 0.57;
  for (let i = 0; i < roadGraph.mainSegments.length; i++) {
    const s = roadGraph.mainSegments[i];
    const dx = s.x2 - s.x1;
    const dz = s.z2 - s.z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 0.01) continue;
    const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (z - s.z1) * dz) / lenSq));
    const px = s.x1 + dx * t;
    const pz = s.z1 + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < bestDist) {
      bestDist = d;
      bestYaw = Math.atan2(dx, dz);
    }
  }
  return bestYaw;
}

/**
 * 5) AGENTE PERFORMANCE & 3D RENDERING:
 * Merges the ~3724 buildings into grouped BufferGeometries by material palette,
 * merges roads, markings, bridges, and waterways, and uses InstancedMesh for trees.
 * Keeps draw calls around ~20-35 (well below the <300 target)!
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

  // --- 1. MERGED ROADS, SIDEWALKS & BRIDGES ---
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

  roadGraph.segments.forEach((seg) => {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) return;

    const nx = -dz / len;
    const nz = dx / len;
    const halfW = seg.width * 0.5;
    const sidewalkHalfW = halfW + (seg.width >= 6 ? 1.5 : 0.7);

    const steps = Math.max(2, Math.ceil(len / 20));
    const baseIdx = asphaltPositions.length / 3;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = seg.x1 + dx * t;
      const cz = seg.z1 + dz * t;
      const cy = seg.isBridge ? 0.35 : 0.06;

      const lx = cx - nx * halfW;
      const lz = cz - nz * halfW;
      const rx = cx + nx * halfW;
      const rz = cz + nz * halfW;

      asphaltPositions.push(lx, cy, lz, rx, cy, rz);
      asphaltNormals.push(0, 1, 0, 0, 1, 0);
      asphaltUvs.push(0, t * (len / 6), 1, t * (len / 6));

      if (i < steps) {
        const v = baseIdx + i * 2;
        asphaltIndices.push(v, v + 1, v + 2);
        asphaltIndices.push(v + 1, v + 3, v + 2);
      }
    }

    // Subtle sidewalk curb strip under roads
    const sBase = sidewalkPositions.length / 3;
    const sy = seg.isBridge ? 0.31 : 0.025;
    sidewalkPositions.push(
      seg.x1 - nx * sidewalkHalfW, sy, seg.z1 - nz * sidewalkHalfW,
      seg.x1 + nx * sidewalkHalfW, sy, seg.z1 + nz * sidewalkHalfW,
      seg.x2 - nx * sidewalkHalfW, sy, seg.z2 - nz * sidewalkHalfW,
      seg.x2 + nx * sidewalkHalfW, sy, seg.z2 + nz * sidewalkHalfW,
    );
    sidewalkNormals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    sidewalkIndices.push(sBase, sBase + 1, sBase + 2, sBase + 1, sBase + 3, sBase + 2);

    // Centerline markings on wider roads (>= 8.5m)
    if (seg.width >= 8.5) {
      const mBaseIdx = markingPositions.length / 3;
      const dashSteps = Math.max(2, Math.ceil(len / 8));
      for (let i = 0; i <= dashSteps; i++) {
        const t = i / dashSteps;
        const cx = seg.x1 + dx * t;
        const cz = seg.z1 + dz * t;
        const cy = seg.isBridge ? 0.38 : 0.08;

        markingPositions.push(
          cx - nx * 0.12, cy, cz - nz * 0.12,
          cx + nx * 0.12, cy, cz + nz * 0.12,
        );
        markingNormals.push(0, 1, 0, 0, 1, 0);

        if (i < dashSteps && i % 2 === 0) {
          const v = mBaseIdx + i * 2;
          markingIndices.push(v, v + 1, v + 2);
          markingIndices.push(v + 1, v + 3, v + 2);
        }
      }
    }

    // Concrete side barriers on bridges
    if (seg.isBridge) {
      const bBase = bridgePositions.length / 3;
      const yBottom = 0.0;
      const yTop = 1.25;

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

  // Sidewalk mesh
  if (sidewalkPositions.length > 0) {
    const swGeo = new THREE.BufferGeometry();
    swGeo.setAttribute('position', new THREE.Float32BufferAttribute(sidewalkPositions, 3));
    swGeo.setAttribute('normal', new THREE.Float32BufferAttribute(sidewalkNormals, 3));
    swGeo.setIndex(sidewalkIndices);
    const swMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const swMesh = new THREE.Mesh(swGeo, swMat);
    swMesh.receiveShadow = true;
    roadsGroup.add(swMesh);
  }

  // Road mesh
  const asphaltGeo = new THREE.BufferGeometry();
  asphaltGeo.setAttribute('position', new THREE.Float32BufferAttribute(asphaltPositions, 3));
  asphaltGeo.setAttribute('normal', new THREE.Float32BufferAttribute(asphaltNormals, 3));
  asphaltGeo.setAttribute('uv', new THREE.Float32BufferAttribute(asphaltUvs, 2));
  asphaltGeo.setIndex(asphaltIndices);

  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0x3b4252,
    roughness: 0.84,
    metalness: 0.06,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = true;
  roadsGroup.add(asphaltMesh);

  // Markings mesh
  if (markingPositions.length > 0) {
    const markGeo = new THREE.BufferGeometry();
    markGeo.setAttribute('position', new THREE.Float32BufferAttribute(markingPositions, 3));
    markGeo.setAttribute('normal', new THREE.Float32BufferAttribute(markingNormals, 3));
    markGeo.setIndex(markingIndices);
    const markMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    roadsGroup.add(new THREE.Mesh(markGeo, markMat));
  }

  // Bridge railings mesh
  if (bridgePositions.length > 0) {
    const bridgeGeo = new THREE.BufferGeometry();
    bridgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(bridgePositions, 3));
    bridgeGeo.setIndex(bridgeIndices);
    bridgeGeo.computeVertexNormals();
    const bridgeMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.65,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });
    roadsGroup.add(new THREE.Mesh(bridgeGeo, bridgeMat));
  }

  // --- 2. MERGED WATERWAYS & PARK/PITCH AREAS ---
  const waterPositions: number[] = [];
  const waterIndices: number[] = [];
  const parkPositions: number[] = [];
  const parkIndices: number[] = [];

  dataset.areas.forEach((area) => {
    const kind = area[0];
    const pts = area[2];
    if (pts.length < 3) return;

    if (kind === 'river') {
      const halfW = 16.0;
      const bBase = waterPositions.length / 3;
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

        const y = -0.25;
        waterPositions.push(
          x - nx * halfW, y, z - nz * halfW,
          x + nx * halfW, y, z + nz * halfW,
        );
      }
      const addedVerts = (waterPositions.length / 3 - bBase) / 2;
      for (let i = 0; i < addedVerts - 1; i++) {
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
      const cy = 0.02;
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
      color: 0x0ea5e9,
      roughness: 0.18,
      metalness: 0.35,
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
      color: 0x22c55e,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    areasGroup.add(new THREE.Mesh(parkGeo, parkMat));
  }

  // --- 3. MERGED BUILDINGS (6 Bright Daytime Wall Buckets + 1 Roof Bucket) ---
  const PALETTE_COUNT = 6;
  const wallPositions: number[][] = Array.from({ length: PALETTE_COUNT }, () => []);
  const wallNormals: number[][] = Array.from({ length: PALETTE_COUNT }, () => []);
  const wallIndices: number[][] = Array.from({ length: PALETTE_COUNT }, () => []);

  const roofPositions: number[] = [];
  const roofNormals: number[] = [];
  const roofIndices: number[] = [];

  // Luminance >= 0.45 across every wall palette, DoubleSide avoids inside-out OSM winding
  const wallMaterials = [
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72, metalness: 0.04, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.74, metalness: 0.04, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.76, metalness: 0.04, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: 0xe0e7ff, roughness: 0.74, metalness: 0.04, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: 0xdcfce7, roughness: 0.76, metalness: 0.04, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: 0xfecdd3, roughness: 0.75, metalness: 0.04, side: THREE.DoubleSide }),
  ];

  const roofMaterial = new THREE.MeshStandardMaterial({
    color: 0xb45309,
    roughness: 0.78,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  const validBuildings = collisionSystem.validBuildings;

  validBuildings.forEach((b, bIdx) => {
    const bucket = bIdx % PALETTE_COUNT;
    const wPos = wallPositions[bucket];
    const wNorm = wallNormals[bucket];
    const wIdx = wallIndices[bucket];

    const pts = b.points;
    const ptsCount = pts.length;
    if (ptsCount < 3) return;
    const baseY = 0;
    const topY = b.height;

    // Extrude walls along closed polygon perimeter
    const lastClosed =
      pts[0][0] === pts[ptsCount - 1][0] && pts[0][1] === pts[ptsCount - 1][1];
    const edgeCount = lastClosed ? ptsCount - 1 : ptsCount;

    for (let i = 0; i < edgeCount; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % edgeCount];

      const dx = p2[0] - p1[0];
      const dz = p2[1] - p1[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.08) continue;

      const nx = dz / len;
      const nz = -dx / len;

      const vBase = wPos.length / 3;

      wPos.push(
        p1[0], baseY, p1[1],
        p2[0], baseY, p2[1],
        p1[0], topY,  p1[1],
        p2[0], topY,  p2[1],
      );
      wNorm.push(
        nx, 0, nz,
        nx, 0, nz,
        nx, 0, nz,
        nx, 0, nz,
      );
      wIdx.push(
        vBase, vBase + 1, vBase + 2,
        vBase + 1, vBase + 3, vBase + 2,
      );
    }

    // Roof cap via ShapeUtils.triangulateShape (handles convex and concave L-shaped footprints!)
    if (edgeCount >= 3) {
      const contour = [];
      for (let i = 0; i < edgeCount; i++) {
        contour.push(new THREE.Vector2(pts[i][0], pts[i][1]));
      }
      const triangles = THREE.ShapeUtils.triangulateShape(contour, []);
      const rBase = roofPositions.length / 3;
      const ry = topY + 0.06;
      for (let i = 0; i < edgeCount; i++) {
        roofPositions.push(pts[i][0], ry, pts[i][1]);
        roofNormals.push(0, 1, 0);
      }
      for (let t = 0; t < triangles.length; t++) {
        const tri = triangles[t];
        roofIndices.push(rBase + tri[0], rBase + tri[1], rBase + tri[2]);
      }
    }
  });

  // Create merged building meshes
  for (let i = 0; i < PALETTE_COUNT; i++) {
    if (wallPositions[i].length === 0) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(wallPositions[i], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(wallNormals[i], 3));
    geo.setIndex(wallIndices[i]);

    const mesh = new THREE.Mesh(geo, wallMaterials[i]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    buildingsGroup.add(mesh);
  }

  if (roofPositions.length > 0) {
    const roofGeo = new THREE.BufferGeometry();
    roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofPositions, 3));
    roofGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roofNormals, 3));
    roofGeo.setIndex(roofIndices);
    const roofMesh = new THREE.Mesh(roofGeo, roofMaterial);
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    buildingsGroup.add(roofMesh);
  }

  // --- 4. INSTANCED TREES (Properly non-indexed merge in 1 draw call) ---
  const treePositions: [number, number][] = [];
  dataset.areas
    .filter((a) => a[0] === 'park' || a[0] === 'wood' || a[0] === 'scrub')
    .forEach((a) => {
      for (let i = 0; i < a[2].length; i += 2) {
        const [x, z] = a[2][i];
        if (Math.abs(x) < 550 && Math.abs(z) < 550 && !collisionSystem.checkCircle(x, z, 2.0)) {
          treePositions.push([x + 1.2, z - 1.2]);
        }
      }
    });

  roadGraph.mainSegments
    .filter((s) => s.width >= 10)
    .forEach((s, idx) => {
      if (idx % 3 === 0) {
        const mx = (s.x1 + s.x2) * 0.5 + 8.0;
        const mz = (s.z1 + s.z2) * 0.5 + 8.0;
        if (Math.abs(mx) < 520 && Math.abs(mz) < 520 && !collisionSystem.checkCircle(mx, mz, 2.5)) {
          treePositions.push([mx, mz]);
        }
      }
    });

  const treeCount = Math.max(1, treePositions.length);
  const treeTrunkNonIdx = new THREE.CylinderGeometry(0.18, 0.28, 2.4, 6).toNonIndexed();
  treeTrunkNonIdx.translate(0, 1.2, 0);
  const treeCrownNonIdx = new THREE.ConeGeometry(1.6, 3.8, 6).toNonIndexed();
  treeCrownNonIdx.translate(0, 3.5, 0);

  const trunkArr = Array.from(treeTrunkNonIdx.attributes.position.array);
  const crownArr = Array.from(treeCrownNonIdx.attributes.position.array);
  const trunkVerts = trunkArr.length / 3;
  const crownVerts = crownArr.length / 3;

  const treeColors = new Float32Array((trunkVerts + crownVerts) * 3);
  for (let i = 0; i < trunkVerts; i++) {
    treeColors[i * 3] = 0.45;
    treeColors[i * 3 + 1] = 0.28;
    treeColors[i * 3 + 2] = 0.16;
  }
  for (let i = trunkVerts; i < trunkVerts + crownVerts; i++) {
    treeColors[i * 3] = 0.11;
    treeColors[i * 3 + 1] = 0.58;
    treeColors[i * 3 + 2] = 0.24;
  }

  const combinedTreeGeo = new THREE.BufferGeometry();
  combinedTreeGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([...trunkArr, ...crownArr], 3),
  );
  combinedTreeGeo.setAttribute('color', new THREE.BufferAttribute(treeColors, 3));
  combinedTreeGeo.computeVertexNormals();
  treeTrunkNonIdx.dispose();
  treeCrownNonIdx.dispose();

  const treeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.04,
  });

  const treesMesh = new THREE.InstancedMesh(combinedTreeGeo, treeMat, treeCount);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < treeCount; i++) {
    const [tx, tz] = treePositions[i] ?? [18, 18];
    dummy.position.set(tx, 0, tz);
    const scale = 0.85 + ((i * 17) % 10) * 0.04;
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.y = ((i * 73) % 360) * (Math.PI / 180);
    dummy.updateMatrix();
    treesMesh.setMatrixAt(i, dummy.matrix);
  }
  treesMesh.instanceMatrix.needsUpdate = true;
  treesMesh.computeBoundingSphere();
  treesMesh.castShadow = true;
  rootGroup.add(treesMesh);

  // --- 5. DEPÓSITO SÃO JORGE (VISTA ALEGRE) & 3D AVENUE SIGNS ---
  const depotPos = {
    x: 1.7,
    z: 3.0,
    yaw: computeYawAlongNearestSegment(roadGraph, 1.7, 3.0),
    streetName: 'Avenida Cristiano dos Reis Meirelles Filho',
  };

  const spawnPos = {
    x: 1.7,
    z: 3.0,
    yaw: depotPos.yaw,
    streetName: 'Avenida Cristiano dos Reis Meirelles Filho',
  };

  // Visual Depósito São Jorge bay ring & totem right on Av. Cristiano (no invisible collider)
  const depotMarkerGroup = new THREE.Group();
  depotMarkerGroup.position.set(depotPos.x, 0.08, depotPos.z);

  const bayRing = new THREE.Mesh(
    new THREE.RingGeometry(2.6, 3.3, 32),
    new THREE.MeshBasicMaterial({ color: 0x06b6d4, side: THREE.DoubleSide }),
  );
  bayRing.rotation.x = -Math.PI / 2;
  bayRing.position.set(-4.2, 0.02, 2.5);
  depotMarkerGroup.add(bayRing);

  const depotTotem = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 3.4, 0.45),
    new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45 }),
  );
  depotTotem.position.set(-5.8, 1.7, 3.2);
  depotMarkerGroup.add(depotTotem);

  const depotTop = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.7, 0.25),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 }),
  );
  depotTop.position.set(-5.8, 3.55, 3.2);
  depotMarkerGroup.add(depotTop);
  rootGroup.add(depotMarkerGroup);

  const signLocations = [
    { name: 'Av. Cristiano dos Reis Meirelles Filho', x: 6.5, z: 12.0 },
    { name: 'Av. Beira Rio', x: -55.0, z: 465.0 },
    { name: 'Av. Presidente Tancredo Neves', x: -48.0, z: -148.0 },
  ];

  signLocations.forEach((sig) => {
    const signGroup = new THREE.Group();
    signGroup.position.set(sig.x, 0, sig.z);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 2.7, 6),
      new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.3 }),
    );
    pole.position.y = 1.35;
    signGroup.add(pole);

    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.48, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4 }),
    );
    plaque.position.y = 2.55;
    signGroup.add(plaque);

    rootGroup.add(signGroup);
  });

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
      name: 'Posto Vista Alegre · Av. Beira Rio',
      district: 'vila_nova',
      x: gasPt.x,
      z: gasPt.z,
      radius: 12,
    },
    {
      id: 'poi_workshop_1',
      type: 'workshop',
      name: 'Oficina São Pedro · Barra Mansa',
      district: 'industrial',
      x: workshopPt.x,
      z: workshopPt.z,
      radius: 12,
    },
    {
      id: 'poi_wholesale',
      type: 'wholesale',
      name: 'Atacadão do Gás · Av. Tancredo Neves',
      district: 'jardim',
      x: wholesalePt.x,
      z: wholesalePt.z,
      radius: 13,
    },
  ];

  // Add subtle colored ground pad rings for Gas, Workshop, Wholesale on Vista Alegre roads
  [
    { pt: gasPt, color: 0x22c55e },
    { pt: workshopPt, color: 0xeab308 },
    { pt: wholesalePt, color: 0x3b82f6 },
  ].forEach(({ pt, color }) => {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.4, 3.1, 24),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pt.x, 0.09, pt.z);
    rootGroup.add(ring);
  });

  // --- 7. REAL CUSTOMER DELIVERY HOUSES (Verified Dijkstra reachable from Depot!) ---
  const depotNode = roadGraph.getNearestNode(depotPos.x, depotPos.z, true);
  const candidateBuildings = validBuildings.filter((b) => {
    if (Math.abs(b.centerX) > 490 || Math.abs(b.centerZ) > 490) return false;
    const nearestNode = roadGraph.getNearestNode(b.centerX, b.centerZ, true);
    if (!nearestNode) return false;
    const d = Math.hypot(nearestNode.x - b.centerX, nearestNode.z - b.centerZ);
    return d >= 8 && d <= 36;
  });

  const sampledCandidates = candidateSample(candidateBuildings, 64);
  const customers: RealCustomerHouse[] = [];

  sampledCandidates.forEach((b, idx) => {
    const nearestNode = roadGraph.getNearestNode(b.centerX, b.centerZ, true);
    if (!nearestNode || !depotNode) return;

    // Verify real Dijkstra reachability from depot to customer access node
    const routeCheck = roadGraph.findPath(depotNode.id, nearestNode.id);
    if (routeCheck.length === 0) return;

    const streetName =
      roadGraph.getStreetNameAt(nearestNode.x, nearestNode.z) ||
      'Avenida Cristiano dos Reis Meirelles Filho';
    const clientName = `${CLIENT_FIRST_NAMES[customers.length % CLIENT_FIRST_NAMES.length]}`;
    const doorNumber = b.doorNumber;

    // Drop point right at roadside / sidewalk access beside nearest road node
    const dirX = b.centerX - nearestNode.x;
    const dirZ = b.centerZ - nearestNode.z;
    const dist = Math.hypot(dirX, dirZ) || 1;
    const dropX = nearestNode.x + (dirX / dist) * Math.min(dist * 0.4, 5.5);
    const dropZ = nearestNode.z + (dirZ / dist) * Math.min(dist * 0.4, 5.5);

    // Ensure drop point is not inside any building
    if (collisionSystem.checkCircle(dropX, dropZ, 1.5)) {
      return;
    }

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

  const drawCallsEstimate = PALETTE_COUNT + 1 + 4 + 2 + 1 + 7; // ~21 draw calls!

  return {
    rootGroup,
    roadsGroup,
    buildingsGroup,
    areasGroup,
    treesMesh,
    customers,
    reachableCustomersCount: customers.length,
    totalCandidateCustomersCount: sampledCandidates.length,
    depotPos,
    spawnPos,
    realPois,
    drawCallsEstimate,
  };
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
