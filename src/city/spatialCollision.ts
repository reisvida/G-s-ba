import type { ElevationModel } from './elevationLoader';
import { GLB_CATALOG_BY_ID, pickGlbSpecForAnchor } from './glbBuildingCatalog';
import { OsmCompactDataset, RealBuilding, RealRoadSegment } from './osmTypes';

export interface BuildingPruningResult {
  validBuildings: RealBuilding[];
  removedOverlapsCount: number;
  shrunkBuildingsCount: number;
}

export interface PolygonCollisionResult {
  x: number;
  z: number;
  collided: boolean;
  nx: number;
  nz: number;
  hitX: number;
  hitZ: number;
}

interface RiverCorridorSeg {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  halfW: number;
  halfWSq: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface WaterPolygon {
  pts: [number, number][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface RoadCorridorEntry {
  seg: RealRoadSegment;
  swWidth: number;
  edgeDist: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface JunctionEntry {
  x: number;
  z: number;
  clearBase: number;
}

interface OccupancyEntry {
  x: number;
  z: number;
  radius: number;
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): { distSq: number; closestX: number; closestZ: number; t: number } {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    return { distSq: (px - x1) ** 2 + (pz - z1) ** 2, closestX: x1, closestZ: z1, t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  const cx = x1 + dx * t;
  const cz = z1 + dz * t;
  return { distSq: (px - cx) ** 2 + (pz - cz) ** 2, closestX: cx, closestZ: cz, t };
}

function orient(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number {
  return (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
}

function segmentsIntersect(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): boolean {
  const o1 = orient(ax, az, bx, bz, cx, cz);
  const o2 = orient(ax, az, bx, bz, dx, dz);
  const o3 = orient(cx, cz, dx, dz, ax, az);
  const o4 = orient(cx, cz, dx, dz, bx, bz);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

function segmentToSegmentDistSq(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): number {
  if (segmentsIntersect(ax, az, bx, bz, cx, cz, dx, dz)) return 0;
  return Math.min(
    pointToSegmentDistSq(ax, az, cx, cz, dx, dz).distSq,
    pointToSegmentDistSq(bx, bz, cx, cz, dx, dz).distSq,
    pointToSegmentDistSq(cx, cz, ax, az, bx, bz).distSq,
    pointToSegmentDistSq(dx, dz, ax, az, bx, bz).distSq,
  );
}

function isPointInPolygon(px: number, pz: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const zi = pts[i][1];
    const xj = pts[j][0];
    const zj = pts[j][1];
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildObbCorners(
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  yaw: number,
): [number, number][] {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  // Local (+X right, +Z front) rotated by yaw around Y:
  // worldX = cx + lx * cos + lz * sin
  // worldZ = cz - lx * sin + lz * cos
  const signs: [number, number][] = [
    [-halfW, -halfD],
    [halfW, -halfD],
    [halfW, halfD],
    [-halfW, halfD],
  ];
  return signs.map(([lx, lz]) => [
    Number((cx + lx * cos + lz * sin).toFixed(2)),
    Number((cz - lx * sin + lz * cos).toFixed(2)),
  ]);
}

function deterministicHash01(x: number, z: number, salt: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Spatial placement & OBB collision system for CC0 GLB houses/shops in Barra Mansa:
 * - Zero procedural box extrusions; uses OSM building centroids only as invisible position anchors
 *   plus deterministic roadside infill along connected streets.
 * - Guarantees setback behind sidewalks and zero intrusion into roads, intersections, curves,
 *   bridges, river/water bodies, parks, spawn, or delivery zones.
 * - Registers one rotated OBB per placed GLB instance for fast pushback & GPS route sanitization.
 */
export class RealCityCollisionSystem {
  public cellSize = 40;
  private grid = new Map<string, RealBuilding[]>();
  private riverCorridors: RiverCorridorSeg[] = [];
  private waterPolygons: WaterPolygon[] = [];
  public validBuildings: RealBuilding[] = [];
  public removedOverlapsCount = 0;
  public shrunkBuildingsCount = 0;

  constructor(dataset?: OsmCompactDataset, roadSegments?: RealRoadSegment[], elevation?: ElevationModel) {
    if (dataset && roadSegments) {
      this.init(dataset, roadSegments, elevation);
    }
  }

  public init(
    dataset: OsmCompactDataset,
    roadSegments: RealRoadSegment[],
    elevation?: ElevationModel,
  ): BuildingPruningResult {
    this.grid.clear();
    this.riverCorridors = [];
    this.waterPolygons = [];
    this.validBuildings = [];
    this.removedOverlapsCount = 0;
    this.shrunkBuildingsCount = 0;

    // 1. Spatial-hashed vehicle road corridors + bridge segments + junction/curve nodes
    const roadCellSize = 64;
    const roadGrid = new Map<string, RoadCorridorEntry[]>();
    const bridgeCorridors: RoadCorridorEntry[] = [];
    const nodeAccum = new Map<
      string,
      { x: number; z: number; maxW: number; dirs: [number, number][] }
    >();

    const registerJunctionDir = (x: number, z: number, ux: number, uz: number, width: number) => {
      const k = `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
      let rec = nodeAccum.get(k);
      if (!rec) {
        rec = { x, z, maxW: width, dirs: [] };
        nodeAccum.set(k, rec);
      }
      if (width > rec.maxW) rec.maxW = width;
      rec.dirs.push([ux, uz]);
    };

    for (let i = 0; i < roadSegments.length; i++) {
      const seg = roadSegments[i];
      if (seg.type === 'footway' || seg.type === 'steps' || seg.type === 'path') continue;
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.35) continue;

      registerJunctionDir(seg.x1, seg.z1, dx / len, dz / len, seg.width);
      registerJunctionDir(seg.x2, seg.z2, -dx / len, -dz / len, seg.width);

      const swWidth = seg.width >= 9 ? 1.5 : 1.15;
      const edgeDist = seg.width * 0.5 + swWidth;
      const pad = edgeDist + 24;
      const entry: RoadCorridorEntry = {
        seg,
        swWidth,
        edgeDist,
        minX: Math.min(seg.x1, seg.x2) - pad,
        maxX: Math.max(seg.x1, seg.x2) + pad,
        minZ: Math.min(seg.z1, seg.z2) - pad,
        maxZ: Math.max(seg.z1, seg.z2) + pad,
      };
      if (seg.isBridge) {
        bridgeCorridors.push(entry);
      }
      const gx0 = Math.floor(entry.minX / roadCellSize);
      const gx1 = Math.floor(entry.maxX / roadCellSize);
      const gz0 = Math.floor(entry.minZ / roadCellSize);
      const gz1 = Math.floor(entry.maxZ / roadCellSize);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const k = `${gx}_${gz}`;
          let arr = roadGrid.get(k);
          if (!arr) {
            arr = [];
            roadGrid.set(k, arr);
          }
          arr.push(entry);
        }
      }
    }

    const junctionCellSize = 48;
    const junctionGrid = new Map<string, JunctionEntry[]>();
    nodeAccum.forEach((n) => {
      let isJunctionOrSharpCurve = n.dirs.length >= 3;
      if (!isJunctionOrSharpCurve && n.dirs.length === 2) {
        const dot = n.dirs[0][0] * n.dirs[1][0] + n.dirs[0][1] * n.dirs[1][1];
        // Straight road has opposite outgoing dirs (dot ~ -1.0); < 130 deg curve has dot > -0.64
        if (dot > -0.64) {
          isJunctionOrSharpCurve = true;
        }
      }
      if (!isJunctionOrSharpCurve) return;
      const jEntry: JunctionEntry = {
        x: n.x,
        z: n.z,
        clearBase: n.maxW * 0.5 + 3.4,
      };
      const gx = Math.floor(n.x / junctionCellSize);
      const gz = Math.floor(n.z / junctionCellSize);
      const k = `${gx}_${gz}`;
      let arr = junctionGrid.get(k);
      if (!arr) {
        arr = [];
        junctionGrid.set(k, arr);
      }
      arr.push(jEntry);
    });

    // 2. River waterway corridors, water polygons & park polygons
    const parkPolygons: WaterPolygon[] = [];
    dataset.areas.forEach((a) => {
      if (a[0] === 'river' && a[2].length >= 2) {
        const halfW = Math.max(7, (a[3] && a[3] > 0 ? a[3] : 24) * 0.5);
        for (let i = 0; i < a[2].length - 1; i++) {
          const x1 = a[2][i][0];
          const z1 = a[2][i][1];
          const x2 = a[2][i + 1][0];
          const z2 = a[2][i + 1][1];
          this.riverCorridors.push({
            x1,
            z1,
            x2,
            z2,
            halfW,
            halfWSq: halfW * halfW,
            minX: Math.min(x1, x2) - halfW,
            maxX: Math.max(x1, x2) + halfW,
            minZ: Math.min(z1, z2) - halfW,
            maxZ: Math.max(z1, z2) + halfW,
          });
        }
      } else if ((a[0] === 'water' || a[0] === 'park' || a[0] === 'wood' || a[0] === 'scrub') && a[2].length >= 3) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const p of a[2]) {
          if (p[0] < minX) minX = p[0];
          if (p[0] > maxX) maxX = p[0];
          if (p[1] < minZ) minZ = p[1];
          if (p[1] > maxZ) maxZ = p[1];
        }
        const wp: WaterPolygon = { pts: a[2], minX, maxX, minZ, maxZ };
        if (a[0] === 'water') {
          this.waterPolygons.push(wp);
        } else if (maxX - minX <= 160 && maxZ - minZ <= 160) {
          parkPolygons.push(wp);
        }
      }
    });

    // 3. Occupancy grid to prevent any two placed GLB houses from intersecting
    const occCell = 32;
    const occGrid = new Map<string, OccupancyEntry[]>();
    const hasOccupancyOverlap = (ax: number, az: number, radius: number): boolean => {
      const gx0 = Math.floor((ax - radius - 14) / occCell);
      const gx1 = Math.floor((ax + radius + 14) / occCell);
      const gz0 = Math.floor((az - radius - 14) / occCell);
      const gz1 = Math.floor((az + radius + 14) / occCell);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const list = occGrid.get(`${gx}_${gz}`);
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const o = list[i];
            const minD = radius + o.radius + 1.05;
            if ((ax - o.x) ** 2 + (az - o.z) ** 2 < minD * minD) {
              return true;
            }
          }
        }
      }
      return false;
    };
    const registerOccupancy = (ax: number, az: number, radius: number) => {
      const gx = Math.floor(ax / occCell);
      const gz = Math.floor(az / occCell);
      const k = `${gx}_${gz}`;
      let list = occGrid.get(k);
      if (!list) {
        list = [];
        occGrid.set(k, list);
      }
      list.push({ x: ax, z: az, radius });
    };

    const bounds = dataset.meta.bounds ?? { minX: -760, maxX: 2860, minZ: -380, maxZ: 3740 };
    const osmPois = dataset.pois ?? [];

    const findNearestRoad = (
      px: number,
      pz: number,
    ): { entry: RoadCorridorEntry; cx: number; cz: number; dist: number } | null => {
      const gx = Math.floor(px / roadCellSize);
      const gz = Math.floor(pz / roadCellSize);
      let bestDistSq = 34 * 34;
      let best: { entry: RoadCorridorEntry; cx: number; cz: number; dist: number } | null = null;
      const seen = new Set<RoadCorridorEntry>();

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = roadGrid.get(`${gx + dx}_${gz + dz}`);
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const e = list[i];
            if (seen.has(e)) continue;
            seen.add(e);
            if (e.seg.isBridge) continue;
            const res = pointToSegmentDistSq(px, pz, e.seg.x1, e.seg.z1, e.seg.x2, e.seg.z2);
            if (res.distSq < bestDistSq) {
              bestDistSq = res.distSq;
              best = {
                entry: e,
                cx: res.closestX,
                cz: res.closestZ,
                dist: Math.sqrt(res.distSq),
              };
            }
          }
        }
      }
      return best;
    };

    const isOuterFootprintClear = (
      ax: number,
      az: number,
      outerCorners: [number, number][],
      outerHalfDiag: number,
    ): boolean => {
      // Keep central Vista Alegre depot/spawn area clear
      if (Math.hypot(ax - 1.7, az - 3.0) < 18.5) return false;
      if (
        ax < bounds.minX + 12 ||
        ax > bounds.maxX - 12 ||
        az < bounds.minZ + 12 ||
        az > bounds.maxZ - 12
      ) {
        return false;
      }

      // Check river & water bodies across center + all 4 outer corners
      for (let i = 0; i < this.riverCorridors.length; i++) {
        const rc = this.riverCorridors[i];
        const pad = rc.halfW + 4.5 + outerHalfDiag;
        if (ax < rc.minX - pad || ax > rc.maxX + pad || az < rc.minZ - pad || az > rc.maxZ + pad) {
          continue;
        }
        const safeSq = (rc.halfW + 4.5) ** 2;
        if (pointToSegmentDistSq(ax, az, rc.x1, rc.z1, rc.x2, rc.z2).distSq < safeSq) return false;
        for (let ci = 0; ci < outerCorners.length; ci++) {
          const c = outerCorners[ci];
          if (pointToSegmentDistSq(c[0], c[1], rc.x1, rc.z1, rc.x2, rc.z2).distSq < safeSq) {
            return false;
          }
        }
      }

      for (let i = 0; i < this.waterPolygons.length; i++) {
        const wp = this.waterPolygons[i];
        if (
          ax + outerHalfDiag < wp.minX ||
          ax - outerHalfDiag > wp.maxX ||
          az + outerHalfDiag < wp.minZ ||
          az - outerHalfDiag > wp.maxZ
        ) {
          continue;
        }
        if (isPointInPolygon(ax, az, wp.pts)) return false;
        for (let ci = 0; ci < outerCorners.length; ci++) {
          if (isPointInPolygon(outerCorners[ci][0], outerCorners[ci][1], wp.pts)) return false;
        }
      }

      // Check bridges & bridgeheads
      for (let i = 0; i < bridgeCorridors.length; i++) {
        const bc = bridgeCorridors[i];
        const safeBridge = bc.edgeDist + outerHalfDiag + 13.5;
        if (
          pointToSegmentDistSq(ax, az, bc.seg.x1, bc.seg.z1, bc.seg.x2, bc.seg.z2).distSq <
          safeBridge * safeBridge
        ) {
          return false;
        }
      }

      // Check junctions & tight curves
      const jgx = Math.floor(ax / junctionCellSize);
      const jgz = Math.floor(az / junctionCellSize);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const jList = junctionGrid.get(`${jgx + dx}_${jgz + dz}`);
          if (!jList) continue;
          for (let ji = 0; ji < jList.length; ji++) {
            const j = jList[ji];
            const minJ = j.clearBase + outerHalfDiag;
            if ((ax - j.x) ** 2 + (az - j.z) ** 2 < minJ * minJ) {
              return false;
            }
          }
        }
      }

      // Check ALL nearby vehicle road corridors against ALL 4 outer corners + edges
      const rgx = Math.floor(ax / roadCellSize);
      const rgz = Math.floor(az / roadCellSize);
      const checkedRoads = new Set<RoadCorridorEntry>();
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const rList = roadGrid.get(`${rgx + dx}_${rgz + dz}`);
          if (!rList) continue;
          for (let ri = 0; ri < rList.length; ri++) {
            const rc = rList[ri];
            if (checkedRoads.has(rc)) continue;
            checkedRoads.add(rc);
            if (
              ax + outerHalfDiag < rc.minX ||
              ax - outerHalfDiag > rc.maxX ||
              az + outerHalfDiag < rc.minZ ||
              az - outerHalfDiag > rc.maxZ
            ) {
              continue;
            }
            const clearEdgeSq = (rc.edgeDist + 1.2) ** 2;
            if (
              pointToSegmentDistSq(ax, az, rc.seg.x1, rc.seg.z1, rc.seg.x2, rc.seg.z2).distSq <
              (rc.edgeDist + 2.0) ** 2
            ) {
              return false;
            }
            if (isPointInPolygon(rc.seg.x1, rc.seg.z1, outerCorners) || isPointInPolygon(rc.seg.x2, rc.seg.z2, outerCorners)) {
              return false;
            }
            for (let ei = 0; ei < outerCorners.length; ei++) {
              const p1 = outerCorners[ei];
              const p2 = outerCorners[(ei + 1) % outerCorners.length];
              if (
                segmentToSegmentDistSq(p1[0], p1[1], p2[0], p2[1], rc.seg.x1, rc.seg.z1, rc.seg.x2, rc.seg.z2) <
                clearEdgeSq
              ) {
                return false;
              }
            }
          }
        }
      }

      // Check park polygons
      for (let i = 0; i < parkPolygons.length; i++) {
        const pk = parkPolygons[i];
        if (ax < pk.minX || ax > pk.maxX || az < pk.minZ || az > pk.maxZ) continue;
        if (isPointInPolygon(ax, az, pk.pts)) return false;
      }

      return true;
    };

    let bldgSeq = 0;
    const tryPlaceAnchor = (
      rawCx: number,
      rawCz: number,
      hash01: number,
      isOsmAnchor: boolean,
      addrStreet?: string,
      addrHouseNumber?: string,
      forcedSpecId?: string,
      preferredRoad?: { entry: RoadCorridorEntry; cx: number; cz: number; dist: number },
    ): boolean => {
      const roadMatch = preferredRoad ?? findNearestRoad(rawCx, rawCz);
      if (!roadMatch) {
        if (isOsmAnchor) this.removedOverlapsCount++;
        return false;
      }

      const { entry, cx: roadPtX, cz: roadPtZ, dist } = roadMatch;
      let awayX = rawCx - roadPtX;
      let awayZ = rawCz - roadPtZ;
      const awayLen = Math.hypot(awayX, awayZ);
      if (awayLen < 0.05) {
        const sdx = entry.seg.x2 - entry.seg.x1;
        const sdz = entry.seg.z2 - entry.seg.z1;
        const sl = Math.hypot(sdx, sdz) || 1;
        awayX = -sdz / sl;
        awayZ = sdx / sl;
      } else {
        awayX /= awayLen;
        awayZ /= awayLen;
      }

      const inCentro = rawCz > 1950 && rawCx > 650;
      const isMainAvenue = entry.seg.width >= 9.5;
      let isCommercialHint = false;
      for (let pi = 0; pi < osmPois.length; pi++) {
        if (Math.hypot(osmPois[pi][2] - rawCx, osmPois[pi][3] - rawCz) < 28) {
          isCommercialHint = true;
          break;
        }
      }

      let probeSlope = 0;
      if (elevation) {
        const y0 = elevation.sampleTerrainY(rawCx, rawCz);
        const y1 = elevation.sampleTerrainY(rawCx + 4.5, rawCz);
        const y2 = elevation.sampleTerrainY(rawCx - 4.5, rawCz);
        const y3 = elevation.sampleTerrainY(rawCx, rawCz + 4.5);
        const y4 = elevation.sampleTerrainY(rawCx, rawCz - 4.5);
        probeSlope = Math.max(y0, y1, y2, y3, y4) - Math.min(y0, y1, y2, y3, y4);
      }

      const spec =
        (forcedSpecId ? GLB_CATALOG_BY_ID.get(forcedSpecId) : undefined) ??
        pickGlbSpecForAnchor(hash01, {
          inCentro,
          isMainAvenue,
          isSteepSlope: probeSlope > 1.35,
          isCommercialHint,
        });

      const scaleVar = 0.93 + ((Math.floor(hash01 * 997) % 15) * 0.01);
      const outerHalfW = spec.rawW * 0.5 * spec.baseScale * scaleVar;
      const outerHalfD = spec.rawD * 0.5 * spec.baseScale * scaleVar;
      const outerHalfDiag = Math.hypot(outerHalfW, outerHalfD);

      const minSetback = entry.edgeDist + outerHalfD + 2.1;
      const targetDist = dist < minSetback ? minSetback + 0.3 + hash01 * 0.8 : Math.min(dist, minSetback + 7.0);
      const ax = roadPtX + awayX * targetDist;
      const az = roadPtZ + awayZ * targetDist;

      // Front door (+Z after baked Math.PI rotation) points directly toward road centerline point
      const yaw = Math.atan2(roadPtX - ax, roadPtZ - az);
      const outerCorners = buildObbCorners(ax, az, outerHalfW, outerHalfD, yaw);

      if (hasOccupancyOverlap(ax, az, outerHalfDiag)) {
        if (isOsmAnchor) this.removedOverlapsCount++;
        return false;
      }

      if (!isOuterFootprintClear(ax, az, outerCorners, outerHalfDiag)) {
        if (isOsmAnchor) this.removedOverlapsCount++;
        return false;
      }

      let centerTerrainY = 0;
      if (elevation) {
        centerTerrainY = elevation.sampleTerrainY(ax, az);
        let minCY = centerTerrainY;
        let maxCY = centerTerrainY;
        for (let ci = 0; ci < outerCorners.length; ci++) {
          const cy = elevation.sampleTerrainY(outerCorners[ci][0], outerCorners[ci][1]);
          if (cy < minCY) minCY = cy;
          if (cy > maxCY) maxCY = cy;
        }
        const maxAllowedSlope = spec.id === 'casa_encosta' ? 3.2 : 2.1;
        if (maxCY - minCY > maxAllowedSlope) {
          if (isOsmAnchor) this.removedOverlapsCount++;
          return false;
        }
      }

      if (dist < minSetback) {
        this.shrunkBuildingsCount++;
      }

      const bodyHalfW = outerHalfW * spec.bodyRatio;
      const bodyHalfD = outerHalfD * spec.bodyRatio;
      const bodyCorners = buildObbCorners(ax, az, bodyHalfW, bodyHalfD, yaw);

      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < bodyCorners.length; i++) {
        const [bx, bz] = bodyCorners[i];
        if (bx < minX) minX = bx;
        if (bx > maxX) maxX = bx;
        if (bz < minZ) minZ = bz;
        if (bz > maxZ) maxZ = bz;
      }

      const baseY = Number((centerTerrainY - spec.terrainSink).toFixed(2));
      const worldHeight = Number((spec.rawH * spec.baseScale * scaleVar).toFixed(2));
      const topY = Number((baseY + worldHeight).toFixed(2));

      const parsedHouseNum = addrHouseNumber ? parseInt(addrHouseNumber, 10) : NaN;
      const doorNumber =
        Number.isFinite(parsedHouseNum) && parsedHouseNum > 0
          ? parsedHouseNum
          : Math.max(12, Math.floor(Math.abs(ax * 1.5 + az * 2.1) % 880) + 10);

      const bldg: RealBuilding = {
        id: `glb_bldg_${bldgSeq++}`,
        glbId: spec.id,
        filePath: spec.filePath,
        points: bodyCorners,
        minX: Number(minX.toFixed(2)),
        maxX: Number(maxX.toFixed(2)),
        minZ: Number(minZ.toFixed(2)),
        maxZ: Number(maxZ.toFixed(2)),
        centerX: Number(ax.toFixed(2)),
        centerZ: Number(az.toFixed(2)),
        width: Number((bodyHalfW * 2).toFixed(2)),
        depth: Number((bodyHalfD * 2).toFixed(2)),
        height: worldHeight,
        baseY,
        topY,
        yaw: Number(yaw.toFixed(4)),
        scale: Number(scaleVar.toFixed(3)),
        streetName: addrStreet || entry.seg.name || '',
        doorNumber,
        addrStreet,
        addrHouseNumber,
        isCommercial: spec.category === 'comercial',
      };

      this.validBuildings.push(bldg);
      this.insertIntoGrid(bldg);
      registerOccupancy(ax, az, outerHalfDiag);
      return true;
    };

    // Pass 0: Optional Gas Station GLBs near Vista Alegre (Beira Rio) & Centro (Domingos Mariano) POIs
    for (const pattern of ['beira rio', 'domingos mariano']) {
      const seg = roadSegments.find(
        (s) => !s.isBridge && s.length >= 18 && s.name.toLowerCase().includes(pattern),
      );
      if (seg) {
        const mx = (seg.x1 + seg.x2) * 0.5;
        const mz = (seg.z1 + seg.z2) * 0.5;
        const dx = seg.x2 - seg.x1;
        const dz = seg.z2 - seg.z1;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        const swWidth = seg.width >= 9 ? 1.5 : 1.15;
        const off = seg.width * 0.5 + swWidth + 8.5;
        tryPlaceAnchor(
          mx + nx * off,
          mz + nz * off,
          0.5,
          false,
          seg.name,
          undefined,
          'posto_combustivel',
          {
            entry: {
              seg,
              swWidth,
              edgeDist: seg.width * 0.5 + swWidth,
              minX: 0,
              maxX: 0,
              minZ: 0,
              maxZ: 0,
            },
            cx: mx,
            cz: mz,
            dist: off,
          },
        );
      }
    }

    // Pass 1: Use OSM building footprints strictly as invisible centroid anchors (zero extrusion!)
    dataset.buildings.forEach((b, idx) => {
      const rawPts = b[2];
      if (!rawPts || rawPts.length < 3) return;
      let cx = 0;
      let cz = 0;
      for (let i = 0; i < rawPts.length; i++) {
        cx += rawPts[i][0];
        cz += rawPts[i][1];
      }
      cx /= rawPts.length;
      cz /= rawPts.length;
      const hash = deterministicHash01(cx, cz, idx + 11);
      tryPlaceAnchor(cx, cz, hash, true, b[3], b[4]);
    });

    // Pass 2: Deterministic roadside infill where streets have sparse OSM building coverage
    for (let si = 0; si < roadSegments.length; si++) {
      const seg = roadSegments[si];
      if (seg.isBridge || seg.length < 18) continue;
      if (seg.type === 'footway' || seg.type === 'steps' || seg.type === 'path') continue;

      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = seg.length;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const swWidth = seg.width >= 9 ? 1.5 : 1.15;
      const baseOff = seg.width * 0.5 + swWidth + 7.4;

      const steps = Math.max(1, Math.floor((len - 12) / 17));
      for (let st = 0; st < steps; st++) {
        const along = 8.5 + st * 17;
        if (along > len - 8.5) break;
        const px = seg.x1 + ux * along;
        const pz = seg.z1 + uz * along;

        for (const side of [1, -1]) {
          const h = deterministicHash01(px + side * 7, pz - side * 5, si * 3 + st);
          const candX = px + nx * side * (baseOff + h * 0.9);
          const candZ = pz + nz * side * (baseOff + h * 0.9);
          tryPlaceAnchor(candX, candZ, h, false, seg.name, undefined);
        }
      }
    }

    return {
      validBuildings: this.validBuildings,
      removedOverlapsCount: this.removedOverlapsCount,
      shrunkBuildingsCount: this.shrunkBuildingsCount,
    };
  }

  /**
   * Removes any building whose body/clearance enters a reserved radius (e.g. final spawn or drop curb).
   */
  public pruneClearanceZone(cx: number, cz: number, radius: number): number {
    let removed = 0;
    const kept: RealBuilding[] = [];
    for (let i = 0; i < this.validBuildings.length; i++) {
      const b = this.validBuildings[i];
      const halfDiag = Math.hypot(b.width * 0.5, b.depth * 0.5);
      if (Math.hypot(b.centerX - cx, b.centerZ - cz) < radius + halfDiag) {
        removed++;
      } else {
        kept.push(b);
      }
    }
    if (removed > 0) {
      this.validBuildings = kept;
      this.grid.clear();
      for (let i = 0; i < kept.length; i++) {
        this.insertIntoGrid(kept[i]);
      }
      this.removedOverlapsCount += removed;
    }
    this.grid.clear();
    for (let i = 0; i < this.validBuildings.length; i++) {
      this.insertIntoGrid(this.validBuildings[i]);
    }
    for (let i = 0; i < this.propColliders.length; i++) {
      this.insertIntoGrid(this.propColliders[i]);
    }
    return removed;
  }

  public propColliders: RealBuilding[] = [];

  public registerPropCollider(
    id: string,
    centerX: number,
    centerZ: number,
    halfW: number,
    halfD: number,
    yaw: number,
    groundY: number,
    height = 2.0,
  ): void {
    const pts = buildObbCorners(centerX, centerZ, halfW, halfD, yaw);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i][0] < minX) minX = pts[i][0];
      if (pts[i][0] > maxX) maxX = pts[i][0];
      if (pts[i][1] < minZ) minZ = pts[i][1];
      if (pts[i][1] > maxZ) maxZ = pts[i][1];
    }
    const col: RealBuilding = {
      id,
      glbId: id,
      filePath: '',
      points: pts,
      minX,
      maxX,
      minZ,
      maxZ,
      centerX,
      centerZ,
      width: halfW * 2,
      depth: halfD * 2,
      height,
      baseY: groundY,
      topY: groundY + height,
      yaw,
      scale: 1,
      streetName: '',
      doorNumber: 0,
      isCommercial: false,
    };
    this.propColliders.push(col);
    this.insertIntoGrid(col);
  }

  private cellKey(gx: number, gz: number): string {
    return `${gx}_${gz}`;
  }

  private insertIntoGrid(b: RealBuilding): void {
    const minGx = Math.floor(b.minX / this.cellSize);
    const maxGx = Math.floor(b.maxX / this.cellSize);
    const minGz = Math.floor(b.minZ / this.cellSize);
    const maxGz = Math.floor(b.maxZ / this.cellSize);

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const k = this.cellKey(gx, gz);
        let list = this.grid.get(k);
        if (!list) {
          list = [];
          this.grid.set(k, list);
        }
        list.push(b);
      }
    }
  }

  public getDistanceToRiver(px: number, pz: number): number {
    let minEdgeDist = 9999;
    for (let i = 0; i < this.riverCorridors.length; i++) {
      const rc = this.riverCorridors[i];
      if (
        px < rc.minX - minEdgeDist ||
        px > rc.maxX + minEdgeDist ||
        pz < rc.minZ - minEdgeDist ||
        pz > rc.maxZ + minEdgeDist
      ) {
        continue;
      }
      const d = Math.sqrt(pointToSegmentDistSq(px, pz, rc.x1, rc.z1, rc.x2, rc.z2).distSq) - rc.halfW;
      if (d <= 0) return 0;
      if (d < minEdgeDist) minEdgeDist = d;
    }
    for (let i = 0; i < this.waterPolygons.length; i++) {
      const wp = this.waterPolygons[i];
      if (
        px < wp.minX - minEdgeDist ||
        px > wp.maxX + minEdgeDist ||
        pz < wp.minZ - minEdgeDist ||
        pz > wp.maxZ + minEdgeDist
      ) {
        continue;
      }
      if (isPointInPolygon(px, pz, wp.pts)) return 0;
      for (let ei = 0; ei < wp.pts.length; ei++) {
        const a = wp.pts[ei];
        const b = wp.pts[(ei + 1) % wp.pts.length];
        const d = Math.sqrt(pointToSegmentDistSq(px, pz, a[0], a[1], b[0], b[1]).distSq);
        if (d < minEdgeDist) minEdgeDist = d;
      }
    }
    return Number(minEdgeDist.toFixed(1));
  }

  public isInsideRiverWater(px: number, pz: number): boolean {
    for (let i = 0; i < this.waterPolygons.length; i++) {
      const wp = this.waterPolygons[i];
      if (px >= wp.minX && px <= wp.maxX && pz >= wp.minZ && pz <= wp.maxZ) {
        if (isPointInPolygon(px, pz, wp.pts)) return true;
      }
    }
    for (let i = 0; i < this.riverCorridors.length; i++) {
      const rc = this.riverCorridors[i];
      if (px < rc.minX || px > rc.maxX || pz < rc.minZ || pz > rc.maxZ) continue;
      if (pointToSegmentDistSq(px, pz, rc.x1, rc.z1, rc.x2, rc.z2).distSq < (rc.halfW - 1.5) ** 2) {
        return true;
      }
    }
    return false;
  }

  public checkCircle(px: number, pz: number, radius = 0.8): boolean {
    const minGx = Math.floor((px - radius) / this.cellSize);
    const maxGx = Math.floor((px + radius) / this.cellSize);
    const minGz = Math.floor((pz - radius) / this.cellSize);
    const maxGz = Math.floor((pz + radius) / this.cellSize);
    const rSq = radius * radius;
    const seen = new Set<string>();

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const list = this.grid.get(this.cellKey(gx, gz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (seen.has(b.id)) continue;
          seen.add(b.id);
          if (
            px + radius < b.minX ||
            px - radius > b.maxX ||
            pz + radius < b.minZ ||
            pz - radius > b.maxZ
          ) {
            continue;
          }
          if (isPointInPolygon(px, pz, b.points)) return true;
          for (let ei = 0; ei < b.points.length; ei++) {
            const p1 = b.points[ei];
            const p2 = b.points[(ei + 1) % b.points.length];
            if (pointToSegmentDistSq(px, pz, p1[0], p1[1], p2[0], p2[1]).distSq < rSq) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  public resolvePolygonDisplacement(
    px: number,
    pz: number,
    radius = 0.85,
  ): PolygonCollisionResult {
    let resX = px;
    let resZ = pz;
    let collided = false;
    let accumNx = 0;
    let accumNz = 0;
    let hitX = px;
    let hitZ = pz;

    const rSq = radius * radius;

    for (let pass = 0; pass < 3; pass++) {
      let anyHitPass = false;
      const minGx = Math.floor((resX - radius - 2) / this.cellSize);
      const maxGx = Math.floor((resX + radius + 2) / this.cellSize);
      const minGz = Math.floor((resZ - radius - 2) / this.cellSize);
      const maxGz = Math.floor((resZ + radius + 2) / this.cellSize);
      const seen = new Set<string>();

      for (let gx = minGx; gx <= maxGx; gx++) {
        for (let gz = minGz; gz <= maxGz; gz++) {
          const list = this.grid.get(this.cellKey(gx, gz));
          if (!list) continue;

          for (let i = 0; i < list.length; i++) {
            const b = list[i];
            if (seen.has(b.id)) continue;
            seen.add(b.id);
            if (
              resX + radius < b.minX ||
              resX - radius > b.maxX ||
              resZ + radius < b.minZ ||
              resZ - radius > b.maxZ
            ) {
              continue;
            }

            const pts = b.points;
            if (pts.length < 3) continue;
            const inside = isPointInPolygon(resX, resZ, pts);

            let bestDistSq = Infinity;
            let bestCx = resX;
            let bestCz = resZ;

            for (let ei = 0; ei < pts.length; ei++) {
              const p1 = pts[ei];
              const p2 = pts[(ei + 1) % pts.length];
              const seg = pointToSegmentDistSq(resX, resZ, p1[0], p1[1], p2[0], p2[1]);
              if (seg.distSq < bestDistSq) {
                bestDistSq = seg.distSq;
                bestCx = seg.closestX;
                bestCz = seg.closestZ;
              }
            }

            if (inside || bestDistSq < rSq) {
              collided = true;
              anyHitPass = true;
              const dist = Math.sqrt(bestDistSq);
              let dx = inside ? bestCx - resX : resX - bestCx;
              let dz = inside ? bestCz - resZ : resZ - bestCz;
              if (dist > 1e-4) {
                dx /= dist;
                dz /= dist;
              } else {
                const cdx = resX - b.centerX;
                const cdz = resZ - b.centerZ;
                const cl = Math.hypot(cdx, cdz) || 1;
                dx = cdx / cl;
                dz = cdz / cl;
              }
              const push = inside ? dist + radius + 0.08 : radius - dist + 0.05;
              resX += dx * push;
              resZ += dz * push;
              if (pass === 0) {
                accumNx += dx;
                accumNz += dz;
                hitX = bestCx;
                hitZ = bestCz;
              }
            }
          }
        }
      }
      if (!anyHitPass) break;
    }

    const nLen = Math.hypot(accumNx, accumNz);
    return {
      x: resX,
      z: resZ,
      collided,
      nx: nLen > 1e-4 ? accumNx / nLen : 0,
      nz: nLen > 1e-4 ? accumNz / nLen : 0,
      hitX,
      hitZ,
    };
  }

  public measureCorridorDiagnostics(
    roadSegments: RealRoadSegment[],
    spawnX: number,
    spawnZ: number,
    minClearance = 2.0,
  ): { buildingsNearCorridor: number; spawnNearestBldgDist: number } {
    const cell = 64;
    const segGrid = new Map<string, RealRoadSegment[]>();
    for (let si = 0; si < roadSegments.length; si++) {
      const s = roadSegments[si];
      if (s.type === 'footway' || s.type === 'steps' || s.type === 'path') continue;
      const threshold = s.width * 0.5 + minClearance;
      const x0 = Math.floor((Math.min(s.x1, s.x2) - threshold) / cell);
      const x1 = Math.floor((Math.max(s.x1, s.x2) + threshold) / cell);
      const z0 = Math.floor((Math.min(s.z1, s.z2) - threshold) / cell);
      const z1 = Math.floor((Math.max(s.z1, s.z2) + threshold) / cell);
      for (let gx = x0; gx <= x1; gx++) {
        for (let gz = z0; gz <= z1; gz++) {
          const k = `${gx}_${gz}`;
          let arr = segGrid.get(k);
          if (!arr) {
            arr = [];
            segGrid.set(k, arr);
          }
          arr.push(s);
        }
      }
    }

    let buildingsNearCorridor = 0;
    for (let bi = 0; bi < this.validBuildings.length; bi++) {
      const b = this.validBuildings[bi];
      const pts = b.points;
      let tooClose = false;
      const gx0 = Math.floor(b.minX / cell);
      const gx1 = Math.floor(b.maxX / cell);
      const gz0 = Math.floor(b.minZ / cell);
      const gz1 = Math.floor(b.maxZ / cell);

      for (let gx = gx0; gx <= gx1 && !tooClose; gx++) {
        for (let gz = gz0; gz <= gz1 && !tooClose; gz++) {
          const list = segGrid.get(`${gx}_${gz}`);
          if (!list) continue;
          for (let si = 0; si < list.length && !tooClose; si++) {
            const s = list[si];
            const threshold = s.width * 0.5 + minClearance;
            const threshSq = threshold * threshold;
            if (
              b.maxX < Math.min(s.x1, s.x2) - threshold ||
              b.minX > Math.max(s.x1, s.x2) + threshold ||
              b.maxZ < Math.min(s.z1, s.z2) - threshold ||
              b.minZ > Math.max(s.z1, s.z2) + threshold
            ) {
              continue;
            }
            if (isPointInPolygon(s.x1, s.z1, pts) || isPointInPolygon(s.x2, s.z2, pts)) {
              tooClose = true;
              break;
            }
            for (let ei = 0; ei < pts.length; ei++) {
              const p1 = pts[ei];
              const p2 = pts[(ei + 1) % pts.length];
              if (segmentToSegmentDistSq(p1[0], p1[1], p2[0], p2[1], s.x1, s.z1, s.x2, s.z2) < threshSq) {
                tooClose = true;
                break;
              }
            }
          }
        }
      }
      if (tooClose) buildingsNearCorridor++;
    }

    let spawnNearestBldgDist = Infinity;
    for (let bi = 0; bi < this.validBuildings.length; bi++) {
      const b = this.validBuildings[bi];
      if (Math.abs(b.centerX - spawnX) > 90 || Math.abs(b.centerZ - spawnZ) > 90) continue;
      const pts = b.points;
      for (let ei = 0; ei < pts.length; ei++) {
        const p1 = pts[ei];
        const p2 = pts[(ei + 1) % pts.length];
        const dSq = pointToSegmentDistSq(spawnX, spawnZ, p1[0], p1[1], p2[0], p2[1]).distSq;
        if (dSq < spawnNearestBldgDist) spawnNearestBldgDist = dSq;
      }
    }

    return {
      buildingsNearCorridor,
      spawnNearestBldgDist: Number.isFinite(spawnNearestBldgDist)
        ? Number(Math.sqrt(spawnNearestBldgDist).toFixed(1))
        : 999,
    };
  }

  public checkSegment(x1: number, z1: number, x2: number, z2: number, margin = 0.8): boolean {
    const minX = Math.min(x1, x2) - margin;
    const maxX = Math.max(x1, x2) + margin;
    const minZ = Math.min(z1, z2) - margin;
    const maxZ = Math.max(z1, z2) + margin;

    const minGx = Math.floor(minX / this.cellSize);
    const maxGx = Math.floor(maxX / this.cellSize);
    const minGz = Math.floor(minZ / this.cellSize);
    const maxGz = Math.floor(maxZ / this.cellSize);

    const mSq = margin * margin;
    const seen = new Set<string>();

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const list = this.grid.get(this.cellKey(gx, gz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (seen.has(b.id)) continue;
          seen.add(b.id);
          if (maxX < b.minX || minX > b.maxX || maxZ < b.minZ || minZ > b.maxZ) {
            continue;
          }
          const pts = b.points;
          if (pts.length < 3) continue;

          if (isPointInPolygon(x1, z1, pts) || isPointInPolygon(x2, z2, pts)) {
            return true;
          }
          const midX = (x1 + x2) * 0.5;
          const midZ = (z1 + z2) * 0.5;
          if (isPointInPolygon(midX, midZ, pts)) {
            return true;
          }

          for (let ei = 0; ei < pts.length; ei++) {
            const p1 = pts[ei];
            const p2 = pts[(ei + 1) % pts.length];
            if (segmentsIntersect(x1, z1, x2, z2, p1[0], p1[1], p2[0], p2[1])) {
              return true;
            }
            if (segmentToSegmentDistSq(x1, z1, x2, z2, p1[0], p1[1], p2[0], p2[1]) < mSq) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  public sanitizeRoute(
    rawPoints: [number, number][],
    snapper?: { snapToNearestRoad: (x: number, z: number, main?: boolean) => { x: number; z: number } | null },
  ): [number, number][] {
    if (rawPoints.length < 2) return rawPoints;

    const filleted: [number, number][] = [rawPoints[0]];

    for (let i = 1; i < rawPoints.length - 1; i++) {
      const prev = filleted[filleted.length - 1];
      const cur = rawPoints[i];
      const next = rawPoints[i + 1];

      const dx1 = cur[0] - prev[0];
      const dz1 = cur[1] - prev[1];
      const len1 = Math.hypot(dx1, dz1);

      const dx2 = next[0] - cur[0];
      const dz2 = next[1] - cur[1];
      const len2 = Math.hypot(dx2, dz2);

      if (len1 < 0.2 || len2 < 0.2) {
        filleted.push(cur);
        continue;
      }

      const dir1X = dx1 / len1;
      const dir1Z = dz1 / len1;
      const dir2X = dx2 / len2;
      const dir2Z = dz2 / len2;

      const hitsAhead = this.checkCircle(cur[0] + dir1X * 3.2, cur[1] + dir1Z * 3.2, 2.2);
      const hitsCur = this.checkCircle(cur[0], cur[1], 1.8);
      const cutsCorner =
        this.checkSegment(prev[0], prev[1], cur[0], cur[1], 0.9) ||
        this.checkSegment(cur[0], cur[1], next[0], next[1], 0.9);

      if (hitsAhead || hitsCur || cutsCorner) {
        const setback = Math.min(len1 * 0.45, 6.2);
        const turnInX = cur[0] - dir1X * setback;
        const turnInZ = cur[1] - dir1Z * setback;

        const advance = Math.min(len2 * 0.45, 6.2);
        const turnOutX = cur[0] + dir2X * advance;
        const turnOutZ = cur[1] + dir2Z * advance;

        if (this.checkSegment(turnInX, turnInZ, turnOutX, turnOutZ, 1.0) && snapper) {
          const midX = (turnInX + turnOutX) * 0.5;
          const midZ = (turnInZ + turnOutZ) * 0.5;
          const roadMid = snapper.snapToNearestRoad(midX, midZ, true);
          if (roadMid && !this.checkCircle(roadMid.x, roadMid.z, 1.4)) {
            filleted.push([Number(turnInX.toFixed(2)), Number(turnInZ.toFixed(2))]);
            filleted.push([Number(roadMid.x.toFixed(2)), Number(roadMid.z.toFixed(2))]);
            filleted.push([Number(turnOutX.toFixed(2)), Number(turnOutZ.toFixed(2))]);
            continue;
          }
        }

        filleted.push([Number(turnInX.toFixed(2)), Number(turnInZ.toFixed(2))]);
        filleted.push([Number(turnOutX.toFixed(2)), Number(turnOutZ.toFixed(2))]);
      } else {
        filleted.push(cur);
      }
    }
    filleted.push(rawPoints[rawPoints.length - 1]);

    const validated: [number, number][] = [filleted[0]];
    for (let i = 0; i < filleted.length - 1; i++) {
      const a = validated[validated.length - 1];
      const b = filleted[i + 1];

      if (this.checkSegment(a[0], a[1], b[0], b[1], 0.85) && snapper) {
        const tVals = [0.33, 0.67];
        const subPts: [number, number][] = [];
        for (const t of tVals) {
          const sx = a[0] + (b[0] - a[0]) * t;
          const sz = a[1] + (b[1] - a[1]) * t;
          const snapped = snapper.snapToNearestRoad(sx, sz, true);
          if (snapped && !this.checkCircle(snapped.x, snapped.z, 1.2)) {
            subPts.push([Number(snapped.x.toFixed(2)), Number(snapped.z.toFixed(2))]);
          }
        }
        if (subPts.length > 0) {
          subPts.forEach((sp) => validated.push(sp));
        }
        validated.push(b);
      } else {
        validated.push(b);
      }
    }

    const deduped: [number, number][] = [validated[0]];
    for (let i = 1; i < validated.length; i++) {
      const prev = deduped[deduped.length - 1];
      const cur = validated[i];
      if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) >= 0.5 || i === validated.length - 1) {
        deduped.push(cur);
      }
    }

    return deduped;
  }

  public resolveDisplacement(
    px: number,
    pz: number,
    radius = 0.85,
  ): { x: number; z: number; z2?: number; collided: boolean } {
    const res = this.resolvePolygonDisplacement(px, pz, radius);
    return { x: res.x, z: res.z, collided: res.collided };
  }
}
