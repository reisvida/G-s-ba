import { CityGraphNode, OsmCompactDataset, RealRoadSegment } from './osmTypes';

export interface RoadGraphBuildResult {
  segments: RealRoadSegment[];
  mainSegments: RealRoadSegment[];
  nodesMap: Map<string, CityGraphNode>;
  largestComponentNodeIds: Set<string>;
  componentsCount: number;
  largestComponentPct: number;
}

/**
 * 1) AGENTE RUAS:
 * Builds the unified road navigation graph from OSM roads, snaps nearby endpoints (<= 8m),
 * connects bridges over Rio Bananal / Rio Paraíba do Sul, and computes the largest connected component.
 */
export class RealRoadGraph {
  public segments: RealRoadSegment[] = [];
  public mainSegments: RealRoadSegment[] = [];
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
    const rawRoads = dataset.roads.map((r, idx) => {
      const name = r[0] || '';
      const type = r[1] || 'residential';
      let width = r[2];
      if (!width || width <= 0) {
        if (name.toLowerCase().includes('avenida')) width = 12.0;
        else if (type === 'tertiary') width = 10.0;
        else if (type === 'footway' || type === 'steps') width = 3.8;
        else if (type === 'service') width = 4.8;
        else width = 7.5; // standard residential street
      }
      const lanes = r[3] > 0 ? r[3] : (width >= 11 ? 2 : 1);
      return {
        id: `osm_r_${idx}`,
        name,
        type,
        width,
        lanes,
        pts: r[4].map((p) => [Number(p[0].toFixed(2)), Number(p[1].toFixed(2))] as [number, number]),
      };
    });

    // 1. Bridges over Rio Bananal & Rio Paraíba do Sul to bridge disconnected riverbank sectors
    // Connects Avenida Beira Rio / Rua Arão Alves de Souza [-57.6, 441.5] across Rio Bananal to Rua Antenor Miguel da Silva [119.5, 363.9]
    rawRoads.push({
      id: 'osm_bridge_bananal',
      name: 'Ponte Rio Bananal',
      type: 'tertiary',
      width: 11.0,
      lanes: 2,
      pts: [
        [-57.6, 441.5],
        [-8.9, 432.4],
        [55.3, 398.2],
        [119.5, 363.9],
      ],
    });

    // Connects north spur across river to Avenida Presidente Tancredo Neves
    rawRoads.push({
      id: 'osm_bridge_paraiba',
      name: 'Ponte Rio Paraíba do Sul',
      type: 'tertiary',
      width: 12.0,
      lanes: 2,
      pts: [
        [-380.5, -393.6],
        [-378.4, -425.3],
      ],
    });

    // 2. Snap endpoints within <= 8m to other road endpoints or segments (inserting split points)
    for (let r1 = 0; r1 < rawRoads.length; r1++) {
      const road1 = rawRoads[r1];
      const endIndices = [0, road1.pts.length - 1];

      for (const eIdx of endIndices) {
        const ep = road1.pts[eIdx];
        let bestDist = 8.0;
        let snapTarget: { type: 'vertex'; x: number; z: number } | { type: 'segment'; r2: number; s: number; x: number; z: number; t: number } | null = null;

        for (let r2 = 0; r2 < rawRoads.length; r2++) {
          if (r1 === r2) continue;
          const road2 = rawRoads[r2];

          // Check vertices
          for (let p2 = 0; p2 < road2.pts.length; p2++) {
            const pt2 = road2.pts[p2];
            const d = Math.hypot(pt2[0] - ep[0], pt2[1] - ep[1]);
            if (d < bestDist) {
              bestDist = d;
              snapTarget = { type: 'vertex', x: pt2[0], z: pt2[1] };
            }
          }

          // Check segments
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

    let segCount = 0;
    rawRoads.forEach((r) => {
      const isBridge = r.name.toLowerCase().includes('ponte');
      for (let i = 0; i < r.pts.length - 1; i++) {
        const p1 = r.pts[i];
        const p2 = r.pts[i + 1];
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        if (len < 0.2) continue;

        const n1 = getNode(p1[0], p1[1], isBridge);
        const n2 = getNode(p2[0], p2[1], isBridge);

        if (n1.id !== n2.id) {
          if (!n1.edges.some((e) => e.toId === n2.id)) {
            n1.edges.push({ toId: n2.id, cost: len, roadName: r.name, isBridge });
          }
          if (!n2.edges.some((e) => e.toId === n1.id)) {
            n2.edges.push({ toId: n1.id, cost: len, roadName: r.name, isBridge });
          }
        }

        this.segments.push({
          id: `${r.id}_s${segCount++}`,
          name: r.name,
          type: r.type,
          width: r.width,
          lanes: r.lanes,
          isBridge,
          x1: p1[0],
          z1: p1[1],
          x2: p2[0],
          z2: p2[1],
          length: len,
        });
      }
    });

    // 4. Compute connected components using BFS
    const visited = new Set<string>();
    const components: Set<string>[] = [];

    for (const [k] of this.nodesMap) {
      if (visited.has(k)) continue;
      const comp = new Set<string>();
      const queue = [k];
      visited.add(k);

      while (queue.length > 0) {
        const curr = queue.shift()!;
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

    // Filter main road segments: only segments where both endpoints belong to largest component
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
    };
  }

  public getNearestNode(x: number, z: number, mainComponentOnly = true): CityGraphNode | null {
    let bestNode: CityGraphNode | null = null;
    let bestDist = Infinity;

    for (const [, n] of this.nodesMap) {
      if (mainComponentOnly && !this.largestComponentNodeIds.has(n.id)) continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bestDist) {
        bestDist = d;
        bestNode = n;
      }
    }
    return bestNode;
  }

  /**
   * Dijkstra shortest path between two nodes in the road graph.
   * Guaranteed to only follow connected streets, and river crossings only via bridges.
   */
  public findPath(startNodeId: string, goalNodeId: string): string[] {
    if (startNodeId === goalNodeId) return [startNodeId];
    if (!this.nodesMap.has(startNodeId) || !this.nodesMap.has(goalNodeId)) return [];

    const dist = new Map<string, number>();
    const prev = new Map<string, string>();
    const unvisited = new Set<string>();

    dist.set(startNodeId, 0);
    unvisited.add(startNodeId);

    // Full graph Dijkstra bound (1672+ nodes)
    let iterations = 0;
    const maxIterations = 25000;

    while (unvisited.size > 0 && iterations++ < maxIterations) {
      let current = '';
      let minDist = Infinity;

      for (const id of unvisited) {
        const d = dist.get(id) ?? Infinity;
        if (d < minDist) {
          minDist = d;
          current = id;
        }
      }

      if (!current || minDist === Infinity) break;
      if (current === goalNodeId) {
        const path: string[] = [current];
        while (prev.has(current)) {
          current = prev.get(current)!;
          path.unshift(current);
        }
        return path;
      }

      unvisited.delete(current);
      const curNode = this.nodesMap.get(current);
      if (!curNode) continue;

      for (const edge of curNode.edges) {
        const alt = minDist + edge.cost;
        if (alt < (dist.get(edge.toId) ?? Infinity)) {
          dist.set(edge.toId, alt);
          prev.set(edge.toId, current);
          unvisited.add(edge.toId);
        }
      }
    }

    return [];
  }

  /**
   * Returns smooth coordinate waypoints for the GPS navigation route
   * starting at (startX, startZ) and ending at (goalX, goalZ).
   */
  public findPathPoints(startX: number, startZ: number, goalX: number, goalZ: number): [number, number][] {
    const startNode = this.getNearestNode(startX, startZ, true);
    const goalNode = this.getNearestNode(goalX, goalZ, true);

    if (!startNode || !goalNode) {
      return [[startX, startZ], [goalX, goalZ]];
    }

    const nodePath = this.findPath(startNode.id, goalNode.id);
    if (nodePath.length === 0) {
      return [[startX, startZ], [startNode.x, startNode.z], [goalNode.x, goalNode.z], [goalX, goalZ]];
    }

    const points: [number, number][] = [[startX, startZ]];
    for (const id of nodePath) {
      const n = this.nodesMap.get(id);
      if (n) points.push([n.x, n.z]);
    }
    points.push([goalX, goalZ]);
    return points;
  }

  /**
   * Queries the closest street name to (x, z) on the real OSM network.
   */
  public getStreetNameAt(x: number, z: number): string {
    let bestName = 'Vista Alegre';
    let bestDist = Infinity;

    for (let i = 0; i < this.segments.length; i++) {
      const s = this.segments[i];
      if (!s.name) continue;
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
}
