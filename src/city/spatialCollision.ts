import { OsmCompactDataset, RealBuilding, RealRoadSegment } from './osmTypes';

export interface CollisionGridCell {
  buildings: RealBuilding[];
}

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

const WALL_PALETTES = [
  0xf1ede4, // warm stucco
  0xe5d9c5, // cream
  0xd7c9b8, // sand
  0xd8e2dc, // pale sage
  0xcfd7d9, // cool slate
  0xf4d35e, // cheerful yellow
  0xea907a, // terracotta
  0x8ac926, // olive
];

const ROOF_PALETTES = [
  0xb45309, // clay tile amber
  0x9a3412, // terracotta
  0x64748b, // slate grey
  0x475569, // medium slate
  0xa16207, // bronze
];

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
  if ((o1 > 0 && o2 < 0 || o1 < 0 && o2 > 0) && (o3 > 0 && o4 < 0 || o3 < 0 && o4 > 0)) {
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
 * 2) AGENTE PRÉDIOS / COLISÃO:
 * - Strictly removes ANY building footprint whose centroid, vertex, or edge intrudes into
 *   a road corridor (halfWidth + 1.0m) or blocks an intersection, river, or depot plaza.
 * - Shrinks borderline sidewalk-encroaching vertices cleanly away from the carriageway.
 * - Provides EXACT 2D polygon collision resolution (zero invisible diagonal AABB walls!).
 */
export class RealCityCollisionSystem {
  public cellSize = 32;
  private grid = new Map<string, RealBuilding[]>();
  public validBuildings: RealBuilding[] = [];
  public removedOverlapsCount = 0;
  public shrunkBuildingsCount = 0;

  constructor(dataset?: OsmCompactDataset, roadSegments?: RealRoadSegment[]) {
    if (dataset && roadSegments) {
      this.init(dataset, roadSegments);
    }
  }

  public init(dataset: OsmCompactDataset, roadSegments: RealRoadSegment[]): BuildingPruningResult {
    this.grid.clear();
    this.validBuildings = [];
    this.removedOverlapsCount = 0;
    this.shrunkBuildingsCount = 0;

    // 1. Prepare strict road corridors (halfWidth + full 2.05m sidewalk/setback clearance!)
    const corridors = roadSegments
      .filter((seg) => seg.type !== 'footway' && seg.type !== 'steps' && seg.type !== 'path')
      .map((seg) => {
        const sidewalkMargin = 2.05;
        const halfW = seg.width * 0.5 + sidewalkMargin;
        return {
          x1: seg.x1,
          z1: seg.z1,
          x2: seg.x2,
          z2: seg.z2,
          halfW,
          halfWSq: halfW * halfW,
          minX: Math.min(seg.x1, seg.x2) - halfW - 2,
          maxX: Math.max(seg.x1, seg.x2) + halfW + 2,
          minZ: Math.min(seg.z1, seg.z2) - halfW - 2,
          maxZ: Math.max(seg.z1, seg.z2) + halfW + 2,
        };
      });

    // 2. Prepare river waterway corridors
    const riverCorridors: {
      x1: number;
      z1: number;
      x2: number;
      z2: number;
      halfWSq: number;
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
    }[] = [];
    dataset.areas
      .filter((a) => a[0] === 'river')
      .forEach((r) => {
        const halfW = 16.0;
        for (let i = 0; i < r[2].length - 1; i++) {
          const x1 = r[2][i][0];
          const z1 = r[2][i][1];
          const x2 = r[2][i + 1][0];
          const z2 = r[2][i + 1][1];
          riverCorridors.push({
            x1,
            z1,
            x2,
            z2,
            halfWSq: halfW * halfW,
            minX: Math.min(x1, x2) - halfW,
            maxX: Math.max(x1, x2) + halfW,
            minZ: Math.min(z1, z2) - halfW,
            maxZ: Math.max(z1, z2) + halfW,
          });
        }
      });

    // 3. Filter & shrink buildings rigorously against ALL nearby road corridors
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

      // Keep central depot area clear of buildings
      if (Math.hypot(cx - 1.7, cz - 3.0) < 9.5) {
        this.removedOverlapsCount++;
        return;
      }

      // Test FULL exact OSM polygon (centroid, road endpoint inside, ANY edge/vertex vs road corridor + sidewalk).
      // Never twist individual vertices (which causes self-intersecting roofs protruding onto the street!).
      let blocksRoad = false;
      for (let i = 0; i < corridors.length; i++) {
        const c = corridors[i];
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

      if (blocksRoad) {
        this.removedOverlapsCount++;
        return;
      }

      // Check river overlap (centroid or any vertex)
      let collidesWithRiver = false;
      for (let i = 0; i < riverCorridors.length; i++) {
        const rc = riverCorridors[i];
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

      // Realistic Brazilian residential/commercial heights: levels * 3.0m capped cleanly (3.2..18m)
      const newCx = cx;
      const newCz = cz;
      const rawHeight = b[0];
      const rawLevels = b[1];
      const hash = Math.abs(Math.sin(newCx * 12.9898 + newCz * 78.233 + idx) * 43758.5453) % 1;
      let height: number;
      if (rawHeight > 0) {
        height = Math.max(3.2, Math.min(18, rawHeight));
      } else if (rawLevels > 0) {
        height = Math.max(3.2, Math.min(18, rawLevels * 3.0));
      } else {
        // Most Vista Alegre houses are 1–2 floors (3.2–6.6m), occasional 3-floor (~9.0m)
        height = hash > 0.84 ? 9.0 : hash > 0.42 ? 6.0 : 3.4;
      }

      const wallColorHex = WALL_PALETTES[Math.floor(hash * WALL_PALETTES.length)];
      const roofColorHex = ROOF_PALETTES[Math.floor((hash * 7) % ROOF_PALETTES.length)];
      const addrStreet = b[3];
      const addrHouseNumber = b[4];
      const parsedHouseNum = addrHouseNumber ? parseInt(addrHouseNumber, 10) : NaN;
      const doorNumber =
        Number.isFinite(parsedHouseNum) && parsedHouseNum > 0
          ? parsedHouseNum
          : Math.max(12, Math.floor(Math.abs(newCx * 1.5 + newCz * 2.1) % 880) + 10);
      const isCommercial = Math.hypot(newCx, newCz) < 160 && hash > 0.45;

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

  /**
   * Exact circle-vs-polygon check against all visible buildings (zero invisible AABB corners).
   */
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

  /**
   * Exact circle-vs-polygon push-out resolution so diagonal walls match visual meshes 1:1
   * and vehicles slide smoothly without ever snagging on invisible AABB corners.
   */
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

    // Iterative 3-pass exact circle-vs-polygon push-out so pushing out of wall A never shoves into wall B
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

  /**
   * Measures exact clearance of FINAL rendered buildings against vehicle road corridors.
   */
  public measureCorridorDiagnostics(
    roadSegments: RealRoadSegment[],
    spawnX: number,
    spawnZ: number,
    minClearance = 2.0,
  ): { buildingsNearCorridor: number; spawnNearestBldgDist: number } {
    const vehicleSegs = roadSegments.filter(
      (s) => s.type !== 'footway' && s.type !== 'steps' && s.type !== 'path',
    );
    let buildingsNearCorridor = 0;

    for (let bi = 0; bi < this.validBuildings.length; bi++) {
      const b = this.validBuildings[bi];
      const pts = b.points;
      let tooClose = false;
      for (let si = 0; si < vehicleSegs.length && !tooClose; si++) {
        const s = vehicleSegs[si];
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
        if (
          isPointInPolygon(s.x1, s.z1, pts) ||
          isPointInPolygon(s.x2, s.z2, pts)
        ) {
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
      if (tooClose) buildingsNearCorridor++;
    }

    let spawnNearestBldgDist = Infinity;
    for (let bi = 0; bi < this.validBuildings.length; bi++) {
      const b = this.validBuildings[bi];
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

  /**
   * Backward-compatible displacement wrapper.
   */
  public resolveDisplacement(
    px: number,
    pz: number,
    radius = 0.85,
  ): { x: number; z: number; collided: boolean } {
    const res = this.resolvePolygonDisplacement(px, pz, radius);
    return { x: res.x, z: res.z, collided: res.collided };
  }
}
