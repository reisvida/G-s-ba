import { CityGraphNode, OsmCompactDataset, RealRoadSegment } from './osmTypes';

export interface RoadGraphBuildResult {
  segments: RealRoadSegment[];
  mainSegments: RealRoadSegment[];
  nodesMap: Map<string, CityGraphNode>;
  largestComponentNodeIds: Set<string>;
  componentsCount: number;
  largestComponentPct: number;
  bridgesCount: number;
}

interface RawRoadWork {
  id: string;
  name: string;
  type: string;
  width: number;
  lanes: number;
  isBridge: boolean;
  pts: [number, number][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function pointToSegDist(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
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

/**
 * Binary min-heap for sub-millisecond Dijkstra on multi-thousand-node city graphs.
 */
class MinHeap {
  private heap: { id: string; cost: number }[] = [];

  public get size(): number {
    return this.heap.length;
  }

  public push(id: string, cost: number): void {
    this.heap.push({ id, cost });
    let i = this.heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.heap[p].cost <= this.heap[i].cost) break;
      const tmp = this.heap[p];
      this.heap[p] = this.heap[i];
      this.heap[i] = tmp;
      i = p;
    }
  }

  public pop(): { id: string; cost: number } | undefined {
    const top = this.heap[0];
    const last = this.heap.pop();
    if (this.heap.length > 0 && last) {
      this.heap[0] = last;
      let i = 0;
      const n = this.heap.length;
      while (true) {
        let smallest = i;
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        if (l < n && this.heap[l].cost < this.heap[smallest].cost) smallest = l;
        if (r < n && this.heap[r].cost < this.heap[smallest].cost) smallest = r;
        if (smallest === i) break;
        const tmp = this.heap[i];
        this.heap[i] = this.heap[smallest];
        this.heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

/**
 * 1) AGENTE RUAS:
 * Builds the unified Barra Mansa + Vista Alegre navigation graph from OSM roads,
 * snaps nearby endpoints (<= 8m) via spatial AABB index, enforces bridge-only river crossings,
 * and computes the largest connected component.
 */
export class RealRoadGraph {
  public segments: RealRoadSegment[] = [];
  public mainSegments: RealRoadSegment[] = [];
  public bridgeSegments: RealRoadSegment[] = [];
  public nodesMap = new Map<string, CityGraphNode>();
  public largestComponentNodeIds = new Set<string>();
  public componentsCount = 1;
  public largestComponentPct = 100;

  constructor(dataset?: OsmCompactDataset) {
    if (dataset) {
      this.buildFromOsm(dataset);
    }
  }

  public buildFromOsm(dataset: OsmCompactDataset): RoadGraphBuildResult {
    const rawRoads: RawRoadWork[] = dataset.roads.map((r, idx) => {
      const name = r[0] || '';
      const type = r[1] || 'residential';
      let width = r[2];
      if (!width || width <= 0) {
        if (name.toLowerCase().includes('avenida') || type === 'primary' || type === 'trunk' || type === 'motorway') {
          width = 12.5;
        } else if (type === 'secondary') {
          width = 10.0;
        } else if (type === 'tertiary') {
          width = 9.0;
        } else if (type === 'service' || type === 'living_street') {
          width = 4.8;
        } else {
          width = 6.5;
        }
      } else {
        width = Math.max(4.5, Math.min(16.0, width));
      }
      const lanes = r[3] > 0 ? r[3] : width >= 11 ? 2 : 1;
      const isBridge =
        Boolean(r[5]) ||
        name.toLowerCase().includes('ponte') ||
        name.toLowerCase().includes('viaduto');
      const pts = r[4].map((p) => [Number(p[0].toFixed(2)), Number(p[1].toFixed(2))] as [number, number]);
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
      return {
        id: `osm_r_${idx}`,
        name,
        type,
        width,
        lanes,
        isBridge,
        pts,
        minX,
        maxX,
        minZ,
        maxZ,
      };
    });

    // Collect river waterways & water polygons so non-bridge segments never route underwater
    const riverLines = dataset.areas
      .filter((a) => a[0] === 'river' && a[2].length >= 2)
      .map((a) => {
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
        return {
          pts: a[2],
          halfW: (a[3] && a[3] > 0 ? a[3] : 24) * 0.5,
          minX,
          maxX,
          minZ,
          maxZ,
        };
      });

    const waterPolys = dataset.areas
      .filter((a) => a[0] === 'water' && a[2].length >= 3)
      .map((a) => {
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
        return { pts: a[2], minX, maxX, minZ, maxZ };
      });

    const isMidpointInWideRiver = (mx: number, mz: number): boolean => {
      for (let i = 0; i < waterPolys.length; i++) {
        const wp = waterPolys[i];
        if (mx < wp.minX || mx > wp.maxX || mz < wp.minZ || mz > wp.maxZ) continue;
        if (isPointInPolygon(mx, mz, wp.pts)) return true;
      }
      for (let i = 0; i < riverLines.length; i++) {
        const rl = riverLines[i];
        if (rl.halfW < 12) continue;
        if (
          mx < rl.minX - rl.halfW ||
          mx > rl.maxX + rl.halfW ||
          mz < rl.minZ - rl.halfW ||
          mz > rl.maxZ + rl.halfW
        ) {
          continue;
        }
        for (let j = 0; j < rl.pts.length - 1; j++) {
          if (
            pointToSegDist(mx, mz, rl.pts[j][0], rl.pts[j][1], rl.pts[j + 1][0], rl.pts[j + 1][1]) <
            rl.halfW * 0.58
          ) {
            return true;
          }
        }
      }
      return false;
    };

    // 2. Spatial-hash accelerated endpoint snapping (<= 8m)
    const snapCellSize = 64;
    const roadSpatial = new Map<string, number[]>();
    for (let i = 0; i < rawRoads.length; i++) {
      const r = rawRoads[i];
      const x0 = Math.floor((r.minX - 10) / snapCellSize);
      const x1 = Math.floor((r.maxX + 10) / snapCellSize);
      const z0 = Math.floor((r.minZ - 10) / snapCellSize);
      const z1 = Math.floor((r.maxZ + 10) / snapCellSize);
      for (let gx = x0; gx <= x1; gx++) {
        for (let gz = z0; gz <= z1; gz++) {
          const k = `${gx}_${gz}`;
          let arr = roadSpatial.get(k);
          if (!arr) {
            arr = [];
            roadSpatial.set(k, arr);
          }
          arr.push(i);
        }
      }
    }

    const seenCandidate = new Uint32Array(rawRoads.length);
    let stamp = 1;

    for (let r1 = 0; r1 < rawRoads.length; r1++) {
      const road1 = rawRoads[r1];
      const endIndices = [0, road1.pts.length - 1];

      for (const eIdx of endIndices) {
        const ep = road1.pts[eIdx];
        let bestDist = 8.0;
        let snapTarget:
          | { type: 'vertex'; x: number; z: number }
          | { type: 'segment'; r2: number; s: number; x: number; z: number; t: number }
          | null = null;

        const gx0 = Math.floor((ep[0] - 9) / snapCellSize);
        const gx1 = Math.floor((ep[0] + 9) / snapCellSize);
        const gz0 = Math.floor((ep[1] - 9) / snapCellSize);
        const gz1 = Math.floor((ep[1] + 9) / snapCellSize);
        stamp++;

        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gz = gz0; gz <= gz1; gz++) {
            const list = roadSpatial.get(`${gx}_${gz}`);
            if (!list) continue;
            for (let li = 0; li < list.length; li++) {
              const r2 = list[li];
              if (r1 === r2 || seenCandidate[r2] === stamp) continue;
              seenCandidate[r2] = stamp;

              const road2 = rawRoads[r2];
              if (
                ep[0] < road2.minX - 9 ||
                ep[0] > road2.maxX + 9 ||
                ep[1] < road2.minZ - 9 ||
                ep[1] > road2.maxZ + 9
              ) {
                continue;
              }

              for (let p2 = 0; p2 < road2.pts.length; p2++) {
                const pt2 = road2.pts[p2];
                const d = Math.hypot(pt2[0] - ep[0], pt2[1] - ep[1]);
                if (d < bestDist) {
                  bestDist = d;
                  snapTarget = { type: 'vertex', x: pt2[0], z: pt2[1] };
                }
              }

              for (let s = 0; s < road2.pts.length - 1; s++) {
                const [x1, z1] = road2.pts[s];
                const [x2, z2] = road2.pts[s + 1];
                const dx = x2 - x1;
                const dz = z2 - z1;
                const lenSq = dx * dx + dz * dz;
                if (lenSq === 0) continue;
                const t = Math.max(0, Math.min(1, ((ep[0] - x1) * dx + (ep[1] - z1) * dz) / lenSq));
                const px = x1 + dx * t;
                const pz = z1 + dz * t;
                const d = Math.hypot(px - ep[0], pz - ep[1]);
                if (d < bestDist) {
                  bestDist = d;
                  snapTarget = { type: 'segment', r2, s, x: px, z: pz, t };
                }
              }
            }
          }
        }

        if (snapTarget) {
          ep[0] = Number(snapTarget.x.toFixed(2));
          ep[1] = Number(snapTarget.z.toFixed(2));
          if (snapTarget.type === 'segment' && snapTarget.t > 0.02 && snapTarget.t < 0.98) {
            rawRoads[snapTarget.r2].pts.splice(snapTarget.s + 1, 0, [
              Number(snapTarget.x.toFixed(2)),
              Number(snapTarget.z.toFixed(2)),
            ]);
          }
        }
      }
    }

    // 3. Build Adjacency Graph and RealRoadSegments
    this.nodesMap.clear();
    this.segments = [];
    this.bridgeSegments = [];

    const nodeKey = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;

    const getNode = (x: number, z: number, isBridge = false): CityGraphNode => {
      const k = nodeKey(x, z);
      let n = this.nodesMap.get(k);
      if (!n) {
        n = { id: k, x, z, edges: [], isBridge };
        this.nodesMap.set(k, n);
      }
      if (isBridge) n.isBridge = true;
      return n;
    };

    const seenSegIndex = new Map<string, number>();
    let segCount = 0;

    rawRoads.forEach((r) => {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const p1 = r.pts[i];
        const p2 = r.pts[i + 1];
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        if (len < 0.35) continue;

        const mx = (p1[0] + p2[0]) * 0.5;
        const mz = (p1[1] + p2[1]) * 0.5;
        // Skip non-bridge spurious roads inside wide river water (only real bridges may cross!)
        if (!r.isBridge && isMidpointInWideRiver(mx, mz)) {
          continue;
        }

        const n1 = getNode(p1[0], p1[1], r.isBridge);
        const n2 = getNode(p2[0], p2[1], r.isBridge);
        if (n1.id === n2.id) continue;

        const undirKey = n1.id < n2.id ? `${n1.id}|${n2.id}` : `${n2.id}|${n1.id}`;
        const existingIdx = seenSegIndex.get(undirKey);
        if (existingIdx !== undefined) {
          const prev = this.segments[existingIdx];
          if (r.width > prev.width) prev.width = r.width;
          if (!prev.name && r.name) prev.name = r.name;
          if (r.isBridge) prev.isBridge = true;
          continue;
        }

        if (!n1.edges.some((e) => e.toId === n2.id)) {
          n1.edges.push({ toId: n2.id, cost: len, roadName: r.name, isBridge: r.isBridge });
        }
        if (!n2.edges.some((e) => e.toId === n1.id)) {
          n2.edges.push({ toId: n1.id, cost: len, roadName: r.name, isBridge: r.isBridge });
        }

        const segObj: RealRoadSegment = {
          id: `${r.id}_s${segCount++}`,
          name: r.name,
          type: r.type,
          width: r.width,
          lanes: r.lanes,
          isBridge: r.isBridge,
          x1: p1[0],
          z1: p1[1],
          x2: p2[0],
          z2: p2[1],
          length: len,
        };
        seenSegIndex.set(undirKey, this.segments.length);
        this.segments.push(segObj);
        if (r.isBridge) {
          this.bridgeSegments.push(segObj);
        }
      }
    });

    // 4. Compute connected components using BFS (pointer index queue for speed)
    const visited = new Set<string>();
    const components: Set<string>[] = [];

    for (const [k] of this.nodesMap) {
      if (visited.has(k)) continue;
      const comp = new Set<string>();
      const queue = [k];
      let head = 0;
      visited.add(k);

      while (head < queue.length) {
        const curr = queue[head++];
        comp.add(curr);
        const node = this.nodesMap.get(curr);
        if (!node) continue;
        for (const edge of node.edges) {
          if (!visited.has(edge.toId)) {
            visited.add(edge.toId);
            queue.push(edge.toId);
          }
        }
      }
      components.push(comp);
    }

    components.sort((a, b) => b.size - a.size);
    this.componentsCount = components.length;
    this.largestComponentNodeIds = components[0] ?? new Set<string>();

    const totalNodes = Math.max(1, this.nodesMap.size);
    this.largestComponentPct = Number(((this.largestComponentNodeIds.size / totalNodes) * 100).toFixed(1));

    this.mainSegments = this.segments.filter((seg) => {
      const k1 = nodeKey(seg.x1, seg.z1);
      const k2 = nodeKey(seg.x2, seg.z2);
      return this.largestComponentNodeIds.has(k1) && this.largestComponentNodeIds.has(k2);
    });

    return {
      segments: this.segments,
      mainSegments: this.mainSegments,
      nodesMap: this.nodesMap,
      largestComponentNodeIds: this.largestComponentNodeIds,
      componentsCount: this.componentsCount,
      largestComponentPct: this.largestComponentPct,
      bridgesCount: this.bridgeSegments.length,
    };
  }

  public getNearestNode(x: number, z: number, mainComponentOnly = true): CityGraphNode | null {
    let bestNode: CityGraphNode | null = null;
    let bestDistSq = Infinity;

    for (const [, n] of this.nodesMap) {
      if (mainComponentOnly && !this.largestComponentNodeIds.has(n.id)) continue;
      const dx = n.x - x;
      const dz = n.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestNode = n;
      }
    }
    return bestNode;
  }

  /**
   * Fast Binary-Heap Dijkstra shortest path across connected streets & bridges.
   */
  public findPath(startNodeId: string, goalNodeId: string): string[] {
    if (startNodeId === goalNodeId) return [startNodeId];
    if (!this.nodesMap.has(startNodeId) || !this.nodesMap.has(goalNodeId)) return [];

    const dist = new Map<string, number>();
    const prev = new Map<string, string>();
    const heap = new MinHeap();

    dist.set(startNodeId, 0);
    heap.push(startNodeId, 0);

    let iterations = 0;
    const maxIterations = 80000;

    while (heap.size > 0 && iterations++ < maxIterations) {
      const top = heap.pop();
      if (!top) break;
      const current = top.id;
      const curCost = top.cost;

      if (curCost > (dist.get(current) ?? Infinity)) continue;
      if (current === goalNodeId) {
        const path: string[] = [current];
        let step = current;
        while (prev.has(step)) {
          step = prev.get(step)!;
          path.unshift(step);
        }
        return path;
      }

      const curNode = this.nodesMap.get(current);
      if (!curNode) continue;

      for (let i = 0; i < curNode.edges.length; i++) {
        const edge = curNode.edges[i];
        const alt = curCost + edge.cost;
        if (alt < (dist.get(edge.toId) ?? Infinity)) {
          dist.set(edge.toId, alt);
          prev.set(edge.toId, current);
          heap.push(edge.toId, alt);
        }
      }
    }

    return [];
  }

  private nodeKey(x: number, z: number): string {
    return `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  }

  public projectToNearestSegment(
    x: number,
    z: number,
    mainComponentOnly = true,
  ): {
    seg: RealRoadSegment;
    px: number;
    pz: number;
    t: number;
    dist: number;
    startNodeId: string;
    endNodeId: string;
  } | null {
    const pool = mainComponentOnly && this.mainSegments.length > 0 ? this.mainSegments : this.segments;
    if (pool.length === 0) return null;

    let best: {
      seg: RealRoadSegment;
      px: number;
      pz: number;
      t: number;
      dist: number;
      startNodeId: string;
      endNodeId: string;
    } | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < pool.length; i++) {
      const s = pool[i];
      if (s.type === 'footway' || s.type === 'steps' || s.type === 'path') continue;
      if (
        x < Math.min(s.x1, s.x2) - bestDist ||
        x > Math.max(s.x1, s.x2) + bestDist ||
        z < Math.min(s.z1, s.z2) - bestDist ||
        z > Math.max(s.z1, s.z2) + bestDist
      ) {
        continue;
      }
      const dx = s.x2 - s.x1;
      const dz = s.z2 - s.z1;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (z - s.z1) * dz) / lenSq));
      const px = s.x1 + dx * t;
      const pz = s.z1 + dz * t;
      const dist = Math.hypot(x - px, z - pz);
      if (dist < bestDist) {
        bestDist = dist;
        best = {
          seg: s,
          px,
          pz,
          t,
          dist,
          startNodeId: this.nodeKey(s.x1, s.z1),
          endNodeId: this.nodeKey(s.x2, s.z2),
        };
      }
    }
    return best;
  }

  public isPointOnBridge(x: number, z: number): RealRoadSegment | null {
    for (let i = 0; i < this.bridgeSegments.length; i++) {
      const s = this.bridgeSegments[i];
      const margin = s.width * 0.5 + 1.5;
      if (
        x < Math.min(s.x1, s.x2) - margin ||
        x > Math.max(s.x1, s.x2) + margin ||
        z < Math.min(s.z1, s.z2) - margin ||
        z > Math.max(s.z1, s.z2) + margin
      ) {
        continue;
      }
      if (pointToSegDist(x, z, s.x1, s.z1, s.x2, s.z2) <= margin) {
        return s;
      }
    }
    return null;
  }

  public doesRouteCrossBridge(points: [number, number][]): boolean {
    if (points.length < 2 || this.bridgeSegments.length === 0) return false;
    for (let i = 0; i < points.length; i++) {
      if (this.isPointOnBridge(points[i][0], points[i][1])) return true;
      if (i < points.length - 1) {
        const mx = (points[i][0] + points[i + 1][0]) * 0.5;
        const mz = (points[i][1] + points[i + 1][1]) * 0.5;
        if (this.isPointOnBridge(mx, mz)) return true;
      }
    }
    return false;
  }

  public findPathPoints(startX: number, startZ: number, goalX: number, goalZ: number): [number, number][] {
    return this.findPathPointsWithLength(startX, startZ, goalX, goalZ).points;
  }

  /**
   * Finds a road spawn near (preferX, preferZ) in Vista Alegre on the largest connected component
   * facing a direction with >= 60m clear unobstructed sightline ahead.
   */
  public findClearRoadSpawn(
    preferX: number,
    preferZ: number,
    isBlocked: (x: number, z: number, radius: number) => boolean,
  ): { x: number; z: number; yaw: number; streetName: string; width: number } {
    const candidates = this.mainSegments
      .filter(
        (s) =>
          !s.isBridge &&
          s.type !== 'footway' &&
          s.type !== 'steps' &&
          s.type !== 'path' &&
          s.length >= 18 &&
          Math.hypot((s.x1 + s.x2) * 0.5 - preferX, (s.z1 + s.z2) * 0.5 - preferZ) <= 450,
      )
      .map((s) => {
        const dx = s.x2 - s.x1;
        const dz = s.z2 - s.z1;
        const lenSq = dx * dx + dz * dz;
        const t = Math.max(0.18, Math.min(0.82, ((preferX - s.x1) * dx + (preferZ - s.z1) * dz) / Math.max(0.01, lenSq)));
        const px = s.x1 + dx * t;
        const pz = s.z1 + dz * t;
        const dist = Math.hypot(px - preferX, pz - preferZ);
        const isAvenue = s.name.toLowerCase().includes('cristiano') || s.name.toLowerCase().includes('avenida') || s.width >= 10;
        const score =
          dist -
          (isAvenue ? 42 : 0) -
          (s.width >= 9 ? 18 : 0) -
          (s.name ? 10 : 0) -
          (s.length >= 40 ? 28 : 0);
        return { s, px, pz, dist, score, baseYaw: Math.atan2(dx, dz) };
      })
      .sort((a, b) => a.score - b.score);

    const measureSightline = (ox: number, oz: number, yaw: number, maxDist = 120): number => {
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const leftYaw = yaw - 0.14;
      const rightYaw = yaw + 0.14;
      const lx = Math.sin(leftYaw);
      const lz = Math.cos(leftYaw);
      const rx = Math.sin(rightYaw);
      const rz = Math.cos(rightYaw);

      for (let d = 0; d <= maxDist; d += 2.0) {
        if (isBlocked(ox + fx * d, oz + fz * d, d === 0 ? 2.4 : 2.3)) {
          return d;
        }
        if (d >= 8) {
          if (
            isBlocked(ox + lx * d, oz + lz * d, 1.8) ||
            isBlocked(ox + rx * d, oz + rz * d, 1.8)
          ) {
            return d;
          }
        }
      }
      return maxDist;
    };

    const isAheadBlockedByTJunctionBuilding = (ox: number, oz: number, yaw: number, seg: RealRoadSegment): boolean => {
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const n1 = this.nodesMap.get(this.nodeKey(seg.x1, seg.z1));
      const n2 = this.nodesMap.get(this.nodeKey(seg.x2, seg.z2));
      const aheadNode = n2 && (n2.x - ox) * fx + (n2.z - oz) * fz > 0 ? n2 : n1;
      if (!aheadNode) return false;
      const distToNode = Math.hypot(aheadNode.x - ox, aheadNode.z - oz);
      if (distToNode < 65) {
        for (let step = 3; step <= 18; step += 3) {
          if (isBlocked(aheadNode.x + fx * step, aheadNode.z + fz * step, 2.2)) {
            return true;
          }
        }
      }
      return false;
    };

    for (let i = 0; i < Math.min(candidates.length, 140); i++) {
      const c = candidates[i];
      if (isBlocked(c.px, c.pz, 2.4)) continue;

      for (const yaw of [c.baseYaw, c.baseYaw + Math.PI]) {
        if (isAheadBlockedByTJunctionBuilding(c.px, c.pz, yaw, c.s)) continue;
        const sight = measureSightline(c.px, c.pz, yaw, 120);
        if (sight >= 65) {
          const streetName = c.s.name || this.getStreetNameAt(c.px, c.pz) || 'Vista Alegre';
          return {
            x: Number(c.px.toFixed(2)),
            z: Number(c.pz.toFixed(2)),
            yaw,
            streetName,
            width: c.s.width,
          };
        }
      }
    }

    let bestPick: { x: number; z: number; yaw: number; streetName: string; width: number; clearDist: number } | null = null;
    for (let i = 0; i < Math.min(candidates.length, 160); i++) {
      const c = candidates[i];
      if (isBlocked(c.px, c.pz, 2.4)) continue;

      for (const yaw of [c.baseYaw, c.baseYaw + Math.PI]) {
        const isTJunction = isAheadBlockedByTJunctionBuilding(c.px, c.pz, yaw, c.s);
        const sight = measureSightline(c.px, c.pz, yaw, 120);
        const effectiveDist = isTJunction ? sight - 50 : sight;

        if (!bestPick || effectiveDist > bestPick.clearDist) {
          bestPick = {
            x: Number(c.px.toFixed(2)),
            z: Number(c.pz.toFixed(2)),
            yaw,
            streetName: c.s.name || this.getStreetNameAt(c.px, c.pz) || 'Vista Alegre',
            width: c.s.width,
            clearDist: effectiveDist,
          };
        }
      }
    }

    if (bestPick && bestPick.clearDist >= 45) {
      return {
        x: bestPick.x,
        z: bestPick.z,
        yaw: bestPick.yaw,
        streetName: bestPick.streetName,
        width: bestPick.width,
      };
    }

    const fallback = this.snapToNearestRoad(preferX, preferZ, true);
    if (fallback) {
      return {
        x: fallback.x,
        z: fallback.z,
        yaw: fallback.yaw,
        streetName: fallback.streetName,
        width: fallback.width,
      };
    }
    return { x: preferX, z: preferZ, yaw: 0, streetName: 'Vista Alegre', width: 6.5 };
  }

  public getStreetNameAt(x: number, z: number): string {
    let bestName = 'Barra Mansa';
    let bestDist = Infinity;

    for (let i = 0; i < this.segments.length; i++) {
      const s = this.segments[i];
      if (!s.name) continue;
      if (
        x < Math.min(s.x1, s.x2) - bestDist ||
        x > Math.max(s.x1, s.x2) + bestDist ||
        z < Math.min(s.z1, s.z2) - bestDist ||
        z > Math.max(s.z1, s.z2) + bestDist
      ) {
        continue;
      }
      const dx = s.x2 - s.x1;
      const dz = s.z2 - s.z1;
      const lenSq = dx * dx + dz * dz;
      if (lenSq === 0) continue;
      const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (z - s.z1) * dz) / lenSq));
      const px = s.x1 + dx * t;
      const pz = s.z1 + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < bestDist) {
        bestDist = d;
        bestName = s.name;
      }
    }
    return bestName;
  }

  public snapToNearestRoad(
    x: number,
    z: number,
    mainComponentOnly = true,
  ): { x: number; z: number; yaw: number; streetName: string; dist: number; width: number } | null {
    const proj = this.projectToNearestSegment(x, z, mainComponentOnly);
    if (!proj) return null;
    const dx = proj.seg.x2 - proj.seg.x1;
    const dz = proj.seg.z2 - proj.seg.z1;
    const streetName = proj.seg.name || this.getStreetNameAt(proj.px, proj.pz) || 'Barra Mansa';
    return {
      x: Number(proj.px.toFixed(2)),
      z: Number(proj.pz.toFixed(2)),
      yaw: Math.atan2(dx, dz),
      streetName,
      dist: proj.dist,
      width: proj.seg.width,
    };
  }

  public findPathPointsWithLength(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number,
  ): { points: [number, number][]; lengthMeters: number; found: boolean } {
    const startProj = this.projectToNearestSegment(startX, startZ, true);
    const goalProj = this.projectToNearestSegment(goalX, goalZ, true);
    if (!startProj || !goalProj) {
      return {
        points: [
          [startX, startZ],
          [goalX, goalZ],
        ],
        lengthMeters: Math.hypot(goalX - startX, goalZ - startZ),
        found: false,
      };
    }

    if (startProj.seg.id === goalProj.seg.id) {
      const len = Math.hypot(goalProj.px - startProj.px, goalProj.pz - startProj.pz);
      return {
        points: [
          [startProj.px, startProj.pz],
          [goalProj.px, goalProj.pz],
        ],
        lengthMeters: len,
        found: true,
      };
    }

    const startEnds = [startProj.startNodeId, startProj.endNodeId];
    const goalEnds = [goalProj.startNodeId, goalProj.endNodeId];

    let bestCost = Infinity;
    let bestNodeIds: string[] = [];

    for (const sId of startEnds) {
      const sNode = this.nodesMap.get(sId);
      if (!sNode) continue;
      const startTail = Math.hypot(sNode.x - startProj.px, sNode.z - startProj.pz);

      for (const gId of goalEnds) {
        const gNode = this.nodesMap.get(gId);
        if (!gNode) continue;
        const goalTail = Math.hypot(goalProj.px - gNode.x, goalProj.pz - gNode.z);

        const nodeIds = this.findPath(sId, gId);
        if (nodeIds.length === 0) continue;

        let midLen = 0;
        for (let i = 0; i < nodeIds.length - 1; i++) {
          const a = this.nodesMap.get(nodeIds[i]);
          const b = this.nodesMap.get(nodeIds[i + 1]);
          if (a && b) midLen += Math.hypot(b.x - a.x, b.z - a.z);
        }

        const total = startTail + midLen + goalTail;
        if (total < bestCost) {
          bestCost = total;
          bestNodeIds = nodeIds;
        }
      }
    }

    if (bestNodeIds.length === 0) {
      return {
        points: [
          [startProj.px, startProj.pz],
          [goalProj.px, goalProj.pz],
        ],
        lengthMeters: Math.hypot(goalProj.px - startProj.px, goalProj.pz - startProj.pz),
        found: false,
      };
    }

    const rawPoints: [number, number][] = [[startProj.px, startProj.pz]];
    for (const id of bestNodeIds) {
      const n = this.nodesMap.get(id);
      if (n) rawPoints.push([n.x, n.z]);
    }
    rawPoints.push([goalProj.px, goalProj.pz]);

    const deduped: [number, number][] = [rawPoints[0]];
    for (let i = 1; i < rawPoints.length; i++) {
      const prev = deduped[deduped.length - 1];
      const cur = rawPoints[i];
      if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) >= 0.8 || i === rawPoints.length - 1) {
        deduped.push(cur);
      }
    }

    const points: [number, number][] = [deduped[0]];
    for (let i = 1; i < deduped.length - 1; i++) {
      const a = points[points.length - 1];
      const b = deduped[i];
      const c = deduped[i + 1];
      const v1x = b[0] - a[0];
      const v1z = b[1] - a[1];
      const v2x = c[0] - b[0];
      const v2z = c[1] - b[1];
      const l1 = Math.hypot(v1x, v1z);
      const l2 = Math.hypot(v2x, v2z);
      if (l1 < 0.01 || l2 < 0.01) continue;
      const cosA = (v1x * v2x + v1z * v2z) / (l1 * l2);
      if (cosA < 0.996) {
        points.push(b);
      }
    }
    if (deduped.length > 1) {
      points.push(deduped[deduped.length - 1]);
    }

    let lengthMeters = 0;
    for (let i = 0; i < points.length - 1; i++) {
      lengthMeters += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    }

    return { points, lengthMeters, found: true };
  }
}
