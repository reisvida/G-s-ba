import { OsmCompactDataset, RealBuilding, RealRoadSegment } from './osmTypes';

export interface CollisionGridCell {
  buildings: RealBuilding[];
}

export interface BuildingPruningResult {
  validBuildings: RealBuilding[];
  removedOverlapsCount: number;
  shrunkBuildingsCount: number;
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
): { distSq: number; closestX: number; closestZ: number } {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) {
    return { distSq: (px - x1) ** 2 + (pz - z1) ** 2, closestX: x1, closestZ: z1 };
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  const cx = x1 + dx * t;
  const cz = z1 + dz * t;
  return { distSq: (px - cx) ** 2 + (pz - cz) ** 2, closestX: cx, closestZ: cz };
}

/**
 * 2) AGENTE PRÉDIOS / COLISÃO:
 * Filters out footprints overlapping road corridors, river waterways, or depot bay.
 * Shrinks vertices that intrude onto street carriageways and recomputes AABBs
 * so colisor == prédio visível (zero invisible collision).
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

    // 1. Prepare road segments bounding corridors (width/2 + 1.0m margin)
    const corridors = roadSegments.map((seg) => {
      const halfW = seg.width * 0.5 + 1.0;
      const vertexClearW = seg.width * 0.44;
      return {
        x1: seg.x1,
        z1: seg.z1,
        x2: seg.x2,
        z2: seg.z2,
        halfW,
        halfWSq: halfW * halfW,
        vertexClearW,
        vertexClearWSq: vertexClearW * vertexClearW,
        minX: Math.min(seg.x1, seg.x2) - halfW - 18,
        maxX: Math.max(seg.x1, seg.x2) + halfW + 18,
        minZ: Math.min(seg.z1, seg.z2) - halfW - 18,
        maxZ: Math.max(seg.z1, seg.z2) + halfW + 18,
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

    // 3. Filter & shrink buildings
    dataset.buildings.forEach((b, idx) => {
      const rawPts = b[2];
      if (rawPts.length < 3) return;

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

      // Clear central spawn / depot plaza on Av. Cristiano (1.7, 3.0)
      if (Math.hypot(cx - 1.7, cz - 3.0) < 8.0) {
        this.removedOverlapsCount++;
        return;
      }

      // Check road corridor overlap at building centroid
      let collidesWithRoad = false;
      const nearbyCorridors: typeof corridors = [];
      for (let i = 0; i < corridors.length; i++) {
        const c = corridors[i];
        if (maxX < c.minX || minX > c.maxX || maxZ < c.minZ || minZ > c.maxZ) continue;
        nearbyCorridors.push(c);
        const { distSq } = pointToSegmentDistSq(cx, cz, c.x1, c.z1, c.x2, c.z2);
        if (distSq < c.halfWSq) {
          collidesWithRoad = true;
          break;
        }
      }

      if (collidesWithRoad) {
        this.removedOverlapsCount++;
        return;
      }

      // Check river overlap
      let collidesWithRiver = false;
      for (let i = 0; i < riverCorridors.length; i++) {
        const rc = riverCorridors[i];
        if (maxX < rc.minX || minX > rc.maxX || maxZ < rc.minZ || minZ > rc.maxZ) continue;
        const { distSq } = pointToSegmentDistSq(cx, cz, rc.x1, rc.z1, rc.x2, rc.z2);
        if (distSq < rc.halfWSq) {
          collidesWithRiver = true;
          break;
        }
      }

      if (collidesWithRiver) {
        this.removedOverlapsCount++;
        return;
      }

      // Pull back any building vertices that protrude into the drivable road asphalt
      let wasShrunk = false;
      const pts: [number, number][] = rawPts.map(([vx, vz]) => {
        let px = vx;
        let pz = vz;
        for (let ci = 0; ci < nearbyCorridors.length; ci++) {
          const c = nearbyCorridors[ci];
          const { distSq } = pointToSegmentDistSq(px, pz, c.x1, c.z1, c.x2, c.z2);
          if (distSq < c.vertexClearWSq) {
            // Pull vertex 35% toward centroid to stay clear of driving lane
            px = px + (cx - px) * 0.4;
            pz = pz + (cz - pz) * 0.4;
            wasShrunk = true;
          }
        }
        return [Number(px.toFixed(2)), Number(pz.toFixed(2))];
      });

      if (wasShrunk) {
        this.shrunkBuildingsCount++;
        // Recompute AABB from shrunk vertices so colisor == prédio visível
        minX = Infinity;
        maxX = -Infinity;
        minZ = Infinity;
        maxZ = -Infinity;
        for (let i = 0; i < pts.length; i++) {
          const [px, pz] = pts[i];
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (pz < minZ) minZ = pz;
          if (pz > maxZ) maxZ = pz;
        }
      }

      // Height determination
      const rawHeight = b[0];
      const rawLevels = b[1];
      const hash = Math.abs(Math.sin(cx * 12.9898 + cz * 78.233 + idx) * 43758.5453) % 1;
      let height = rawHeight > 0 ? rawHeight : rawLevels > 0 ? rawLevels * 3.2 : 3.8 + hash * 5.6;
      if (Math.hypot(cx, cz) < 140 && hash > 0.6) {
        height = 8.5 + hash * 6.5;
      }

      const wallColorHex = WALL_PALETTES[Math.floor(hash * WALL_PALETTES.length)];
      const roofColorHex = ROOF_PALETTES[Math.floor((hash * 7) % ROOF_PALETTES.length)];
      const doorNumber = Math.max(12, Math.floor(Math.abs(cx * 1.5 + cz * 2.1) % 880) + 10);
      const isCommercial = Math.hypot(cx, cz) < 160 && hash > 0.45;

      const building: RealBuilding = {
        id: `osm_bldg_${idx}`,
        points: pts,
        minX,
        maxX,
        minZ,
        maxZ,
        centerX: cx,
        centerZ: cz,
        width: maxX - minX,
        depth: maxZ - minZ,
        height: Number(height.toFixed(1)),
        wallColorHex,
        roofColorHex,
        streetName: '',
        doorNumber,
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
   * Fast circle collision with all visible buildings.
   */
  public checkCircle(px: number, pz: number, radius = 0.8): boolean {
    const minGx = Math.floor((px - radius) / this.cellSize);
    const maxGx = Math.floor((px + radius) / this.cellSize);
    const minGz = Math.floor((pz - radius) / this.cellSize);
    const maxGz = Math.floor((pz + radius) / this.cellSize);

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const list = this.grid.get(this.cellKey(gx, gz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (
            px + radius > b.minX &&
            px - radius < b.maxX &&
            pz + radius > b.minZ &&
            pz - radius < b.maxZ
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Resolves vehicle/player displacement against building AABBs.
   */
  public resolveDisplacement(
    px: number,
    pz: number,
    radius = 0.85,
  ): { x: number; z: number; collided: boolean } {
    let resX = px;
    let resZ = pz;
    let collided = false;

    const minGx = Math.floor((px - radius - 2) / this.cellSize);
    const maxGx = Math.floor((px + radius + 2) / this.cellSize);
    const minGz = Math.floor((pz - radius - 2) / this.cellSize);
    const maxGz = Math.floor((pz + radius + 2) / this.cellSize);

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const list = this.grid.get(this.cellKey(gx, gz));
        if (!list) continue;

        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (
            resX + radius > b.minX &&
            resX - radius < b.maxX &&
            resZ + radius > b.minZ &&
            resZ - radius < b.maxZ
          ) {
            collided = true;
            const overlapLeft = resX + radius - b.minX;
            const overlapRight = b.maxX - (resX - radius);
            const overlapTop = resZ + radius - b.minZ;
            const overlapBottom = b.maxZ - (resZ - radius);

            const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
            if (minOverlap === overlapLeft) resX = b.minX - radius;
            else if (minOverlap === overlapRight) resX = b.maxX + radius;
            else if (minOverlap === overlapTop) resZ = b.minZ - radius;
            else resZ = b.maxZ + radius;
          }
        }
      }
    }

    return { x: resX, z: resZ, collided };
  }
}
