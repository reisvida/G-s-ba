import type { ElevationModel } from './elevationLoader';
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

const WALL_PALETTES = [
  0xf1ede4,
  0xe5d9c5,
  0xd7c9b8,
  0xd8e2dc,
  0xcfd7d9,
  0xf4d35e,
  0xea907a,
  0x8ac926,
];

const ROOF_PALETTES = [0xb45309, 0x9a3412, 0x64748b, 0x475569, 0xa16207];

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
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }
  return false;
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

function hasSelfIntersection(pts: [number, number][]): boolean {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (segmentsIntersect(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1])) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 2) AGENTE PRÉDIOS / COLISÃO / RIO:
 * - Removes buildings encroaching on road corridors (+2.05m setback) or rivers.
 * - Seats every building onto real terrain height (`minCornerY - 1.35m` .. `maxCornerY + height`).
 * - Provides O(1) spatial hash polygon collision, plus river distance & water boundary checks.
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

    // 1. Spatial-hashed road corridors for fast pruning across large Barra Mansa bbox
    const roadCellSize = 64;
    const roadGrid = new Map<
      string,
      {
        x1: number;
        z1: number;
        x2: number;
        z2: number;
        halfWSq: number;
        minX: number;
        maxX: number;
        minZ: number;
        maxZ: number;
      }[]
    >();

    for (let i = 0; i < roadSegments.length; i++) {
      const seg = roadSegments[i];
      if (seg.type === 'footway' || seg.type === 'steps' || seg.type === 'path') continue;
      const halfW = seg.width * 0.5 + 2.05;
      const c = {
        x1: seg.x1,
        z1: seg.z1,
        x2: seg.x2,
        z2: seg.z2,
        halfWSq: halfW * halfW,
        minX: Math.min(seg.x1, seg.x2) - halfW - 2,
        maxX: Math.max(seg.x1, seg.x2) + halfW + 2,
        minZ: Math.min(seg.z1, seg.z2) - halfW - 2,
        maxZ: Math.max(seg.z1, seg.z2) + halfW + 2,
      };
      const gx0 = Math.floor(c.minX / roadCellSize);
      const gx1 = Math.floor(c.maxX / roadCellSize);
      const gz0 = Math.floor(c.minZ / roadCellSize);
      const gz1 = Math.floor(c.maxZ / roadCellSize);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const k = `${gx}_${gz}`;
          let arr = roadGrid.get(k);
          if (!arr) {
            arr = [];
            roadGrid.set(k, arr);
          }
          arr.push(c);
        }
      }
    }

    // 2. River waterway corridors & water polygons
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
      } else if (a[0] === 'water' && a[2].length >= 3) {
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
        this.waterPolygons.push({ pts: a[2], minX, maxX, minZ, maxZ });
      }
    });

    // 3. Filter buildings rigorously & compute terrain-seated heights
    dataset.buildings.forEach((b, idx) => {
      const rawPts = b[2];
      if (!rawPts || rawPts.length < 3) return;

      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let cx = 0;
      let cz = 0;

      for (let i = 0; i < rawPts.length; i++) {
        const x = rawPts[i][0];
        const z = rawPts[i][1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
        cx += x;
        cz += z;
      }
      cx /= rawPts.length;
      cz /= rawPts.length;

      // Keep Vista Alegre central depot clear
      if (Math.hypot(cx - 1.7, cz - 3.0) < 9.5) {
        this.removedOverlapsCount++;
        return;
      }

      // Check nearby spatial road grid cells
      let blocksRoad = false;
      const rgx0 = Math.floor(minX / roadCellSize);
      const rgx1 = Math.floor(maxX / roadCellSize);
      const rgz0 = Math.floor(minZ / roadCellSize);
      const rgz1 = Math.floor(maxZ / roadCellSize);
      const checkedCorridors = new Set<object>();

      for (let gx = rgx0; gx <= rgx1 && !blocksRoad; gx++) {
        for (let gz = rgz0; gz <= rgz1 && !blocksRoad; gz++) {
          const list = roadGrid.get(`${gx}_${gz}`);
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const c = list[i];
            if (checkedCorridors.has(c)) continue;
            checkedCorridors.add(c);
            if (maxX < c.minX || minX > c.maxX || maxZ < c.minZ || minZ > c.maxZ) continue;
            if (
              isPointInPolygon(c.x1, c.z1, rawPts) ||
              isPointInPolygon(c.x2, c.z2, rawPts) ||
              pointToSegmentDistSq(cx, cz, c.x1, c.z1, c.x2, c.z2).distSq < c.halfWSq
            ) {
              blocksRoad = true;
              break;
            }
            for (let ei = 0; ei < rawPts.length; ei++) {
              const p1 = rawPts[ei];
              const p2 = rawPts[(ei + 1) % rawPts.length];
              if (segmentToSegmentDistSq(p1[0], p1[1], p2[0], p2[1], c.x1, c.z1, c.x2, c.z2) < c.halfWSq) {
                blocksRoad = true;
                break;
              }
            }
            if (blocksRoad) break;
          }
        }
      }

      if (blocksRoad) {
        this.removedOverlapsCount++;
        return;
      }

      // Check river & water polygon overlap
      let collidesWithRiver = false;
      for (let i = 0; i < this.riverCorridors.length; i++) {
        const rc = this.riverCorridors[i];
        if (maxX < rc.minX || minX > rc.maxX || maxZ < rc.minZ || minZ > rc.maxZ) continue;
        if (pointToSegmentDistSq(cx, cz, rc.x1, rc.z1, rc.x2, rc.z2).distSq < rc.halfWSq) {
          collidesWithRiver = true;
          break;
        }
        for (let vi = 0; vi < rawPts.length; vi++) {
          if (pointToSegmentDistSq(rawPts[vi][0], rawPts[vi][1], rc.x1, rc.z1, rc.x2, rc.z2).distSq < rc.halfWSq) {
            collidesWithRiver = true;
            break;
          }
        }
        if (collidesWithRiver) break;
      }
      if (!collidesWithRiver) {
        for (let i = 0; i < this.waterPolygons.length; i++) {
          const wp = this.waterPolygons[i];
          if (maxX < wp.minX || minX > wp.maxX || maxZ < wp.minZ || minZ > wp.maxZ) continue;
          if (isPointInPolygon(cx, cz, wp.pts)) {
            collidesWithRiver = true;
            break;
          }
        }
      }
      if (collidesWithRiver) {
        this.removedOverlapsCount++;
        return;
      }

      // Clean duplicate closing vertex & reject degenerate slivers
      const pts: [number, number][] = [];
      for (let i = 0; i < rawPts.length; i++) {
        const cur: [number, number] = [Number(rawPts[i][0].toFixed(2)), Number(rawPts[i][1].toFixed(2))];
        const prev = pts[pts.length - 1];
        if (!prev || Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) >= 0.15) {
          pts.push(cur);
        }
      }
      if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.2) {
        pts.pop();
      }
      if (pts.length < 3 || maxX - minX < 1.8 || maxZ - minZ < 1.8 || hasSelfIntersection(pts)) {
        this.removedOverlapsCount++;
        return;
      }

      const newCx = cx;
      const newCz = cz;
      const rawHeight = b[0];
      const rawLevels = b[1];
      const hash = Math.abs(Math.sin(newCx * 12.9898 + newCz * 78.233 + idx) * 43758.5453) % 1;
      const inCentro = newCz > 2100 && newCx > 800;
      let height: number;
      if (rawHeight > 0) {
        height = Math.max(3.2, Math.min(36, rawHeight));
      } else if (rawLevels > 0) {
        height = Math.max(3.2, Math.min(36, rawLevels * 3.0));
      } else if (inCentro) {
        height = hash > 0.85 ? 15.0 : hash > 0.55 ? 9.5 : 6.2;
      } else {
        height = hash > 0.84 ? 9.0 : hash > 0.42 ? 6.0 : 3.4;
      }

      // Seat building at minimum footprint elevation minus 0.5m buried skirt (never floating!)
      let minVertY = 0;
      let maxVertY = 0;
      if (elevation) {
        minVertY = elevation.sampleTerrainY(newCx, newCz);
        maxVertY = minVertY;
        for (let vi = 0; vi < pts.length; vi++) {
          const pA = pts[vi];
          const pB = pts[(vi + 1) % pts.length];
          const vy = elevation.sampleTerrainY(pA[0], pA[1]);
          const my = elevation.sampleTerrainY((pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5);
          if (vy < minVertY) minVertY = vy;
          if (vy > maxVertY) maxVertY = vy;
          if (my < minVertY) minVertY = my;
          if (my > maxVertY) maxVertY = my;
        }
      }
      const baseY = Number((minVertY - 0.5).toFixed(2));
      const topY = Number((maxVertY + height).toFixed(2));

      const wallColorHex = WALL_PALETTES[Math.floor(hash * WALL_PALETTES.length)];
      const roofColorHex = ROOF_PALETTES[Math.floor((hash * 7) % ROOF_PALETTES.length)];
      const addrStreet = b[3];
      const addrHouseNumber = b[4];
      const parsedHouseNum = addrHouseNumber ? parseInt(addrHouseNumber, 10) : NaN;
      const doorNumber =
        Number.isFinite(parsedHouseNum) && parsedHouseNum > 0
          ? parsedHouseNum
          : Math.max(12, Math.floor(Math.abs(newCx * 1.5 + newCz * 2.1) % 880) + 10);
      const isCommercial = inCentro || (Math.hypot(newCx, newCz) < 160 && hash > 0.45);

      const building: RealBuilding = {
        id: `osm_bldg_${idx}`,
        points: pts,
        minX,
        maxX,
        minZ,
        maxZ,
        centerX: newCx,
        centerZ: newCz,
        width: maxX - minX,
        depth: maxZ - minZ,
        height: Number(height.toFixed(1)),
        baseY,
        topY,
        wallColorHex,
        roofColorHex,
        streetName: addrStreet || '',
        doorNumber,
        addrStreet,
        addrHouseNumber,
        isCommercial,
      };

      this.validBuildings.push(building);
      this.insertIntoGrid(building);
    });

    return {
      validBuildings: this.validBuildings,
      removedOverlapsCount: this.removedOverlapsCount,
      shrunkBuildingsCount: this.shrunkBuildingsCount,
    };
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
    // Spatial-hash corridors so checking thousands of Barra Mansa buildings stays < 15ms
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
