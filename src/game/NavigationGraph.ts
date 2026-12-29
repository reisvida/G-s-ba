import { ROAD_SEGMENTS } from './WorldLayout';

/**
 * 4. NAVEGAÇÃO INTELIGENTE (Equivalente WebGL ao Recast Navigation)
 * Lightweight road/intersection nav graph with A* shortest-path search,
 * local steering avoidance, and stuck-agent detection & recovery.
 */
export interface NavNode {
  id: string;
  x: number;
  z: number;
  neighbors: { toId: string; cost: number }[];
}

export class CityNavigationGraph {
  public nodes = new Map<string, NavNode>();
  private nodeList: NavNode[] = [];

  constructor() {
    this.buildFromRoads();
  }

  private key(x: number, z: number): string {
    return `${Math.round(x)},${Math.round(z)}`;
  }

  private ensureNode(x: number, z: number): NavNode {
    const id = this.key(x, z);
    let n = this.nodes.get(id);
    if (!n) {
      n = { id, x: Math.round(x), z: Math.round(z), neighbors: [] };
      this.nodes.set(id, n);
      this.nodeList.push(n);
    }
    return n;
  }

  private buildFromRoads(): void {
    const splits = new Map<string, Set<string>>();

    const addEdge = (a: NavNode, b: NavNode) => {
      if (a.id === b.id) return;
      const cost = Math.hypot(b.x - a.x, b.z - a.z);
      if (!a.neighbors.some((e) => e.toId === b.id)) a.neighbors.push({ toId: b.id, cost });
      if (!b.neighbors.some((e) => e.toId === a.id)) b.neighbors.push({ toId: a.id, cost });
    };

    ROAD_SEGMENTS.forEach((seg) => {
      if (seg.surface === 'alley') return; // Wide vehicle traffic uses paved/main roads
      const pts: { x: number; z: number; t: number }[] = [
        { x: seg.x1, z: seg.z1, t: 0 },
        { x: seg.x2, z: seg.z2, t: 1 },
      ];
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const lenSq = dx * dx + dz * dz || 1;

      // Split at intersections with other segments
      ROAD_SEGMENTS.forEach((other) => {
        if (other.id === seg.id || other.surface === 'alley') return;
        const odx = other.x2 - other.x1;
        const odz = other.z2 - other.z1;
        const denom = dx * odz - dz * odx;
        if (Math.abs(denom) < 0.001) return;
        const t = ((other.x1 - seg.x1) * odz - (other.z1 - seg.z1) * odx) / denom;
        const u = ((other.x1 - seg.x1) * dz - (other.z1 - seg.z1) * dx) / denom;
        if (t > 0.01 && t < 0.99 && u >= -0.01 && u <= 1.01) {
          pts.push({ x: seg.x1 + dx * t, z: seg.z1 + dz * t, t });
        }
      });

      pts.sort((a, b) => a.t - b.t);
      const uniqueKeySet = new Set<string>();
      const orderedNodes: NavNode[] = [];
      for (const p of pts) {
        const k = this.key(p.x, p.z);
        if (!uniqueKeySet.has(k)) {
          uniqueKeySet.add(k);
          orderedNodes.push(this.ensureNode(p.x, p.z));
        }
      }
      for (let i = 0; i < orderedNodes.length - 1; i++) {
        addEdge(orderedNodes[i], orderedNodes[i + 1]);
      }
      void lenSq;
      splits.set(seg.id, uniqueKeySet);
    });
  }

  public getNearestNodeId(x: number, z: number): string | null {
    let bestId: string | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.nodeList.length; i++) {
      const n = this.nodeList[i];
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bestDist) {
        bestDist = d;
        bestId = n.id;
      }
    }
    return bestId;
  }

  /**
   * Standard A* shortest-path search returning ordered node IDs from startId -> goalId.
   */
  public findPath(startId: string, goalId: string): string[] {
    if (startId === goalId) return [startId];
    const goal = this.nodes.get(goalId);
    const start = this.nodes.get(startId);
    if (!start || !goal) return [];

    const open = new Set<string>([startId]);
    const cameFrom = new Map<string, string>();
    const gScore = new Map<string, number>([[startId, 0]]);
    const fScore = new Map<string, number>([
      [startId, Math.hypot(goal.x - start.x, goal.z - start.z)],
    ]);

    let iterations = 0;
    while (open.size > 0 && iterations++ < 4000) {
      let current = '';
      let lowestF = Infinity;
      open.forEach((id) => {
        const fs = fScore.get(id) ?? Infinity;
        if (fs < lowestF) {
          lowestF = fs;
          current = id;
        }
      });

      if (current === goalId) {
        const path: string[] = [current];
        while (cameFrom.has(current)) {
          current = cameFrom.get(current)!;
          path.unshift(current);
        }
        return path;
      }

      open.delete(current);
      const curNode = this.nodes.get(current);
      if (!curNode) continue;
      const curG = gScore.get(current) ?? Infinity;

      for (let i = 0; i < curNode.neighbors.length; i++) {
        const edge = curNode.neighbors[i];
        const tentative = curG + edge.cost;
        if (tentative < (gScore.get(edge.toId) ?? Infinity)) {
          cameFrom.set(edge.toId, current);
          gScore.set(edge.toId, tentative);
          const nn = this.nodes.get(edge.toId);
          const h = nn ? Math.hypot(goal.x - nn.x, goal.z - nn.z) : 0;
          fScore.set(edge.toId, tentative + h);
          open.add(edge.toId);
        }
      }
    }
    return [];
  }

  /**
   * Returns a street-following polyline and total route length in meters using A*.
   */
  public findPathPointsWithLength(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
  ): { points: [number, number][]; lengthMeters: number; found: boolean } {
    const startId = this.getNearestNodeId(fromX, fromZ);
    const goalId = this.getNearestNodeId(toX, toZ);
    if (!startId || !goalId) {
      return {
        points: [
          [fromX, fromZ],
          [toX, toZ],
        ],
        lengthMeters: Math.hypot(toX - fromX, toZ - fromZ),
        found: false,
      };
    }

    const nodePath = this.findPath(startId, goalId);
    if (nodePath.length === 0) {
      const startNode = this.nodes.get(startId);
      const goalNode = this.nodes.get(goalId);
      const fallbackPts: [number, number][] = [[fromX, fromZ]];
      if (startNode) fallbackPts.push([startNode.x, startNode.z]);
      if (goalNode) fallbackPts.push([goalNode.x, goalNode.z]);
      fallbackPts.push([toX, toZ]);
      return {
        points: fallbackPts,
        lengthMeters: Math.hypot(toX - fromX, toZ - fromZ),
        found: false,
      };
    }

    const points: [number, number][] = [[fromX, fromZ]];
    for (let i = 0; i < nodePath.length; i++) {
      const n = this.nodes.get(nodePath[i]);
      if (n) points.push([n.x, n.z]);
    }
    points.push([toX, toZ]);

    let lengthMeters = 0;
    for (let i = 0; i < points.length - 1; i++) {
      lengthMeters += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
    }

    return { points, lengthMeters, found: true };
  }

  /**
   * Computes a lightweight local obstacle-avoidance lateral steering offset
   * so agents smoothly sidestep nearby pedestrians/vehicles/poles.
   */
  public static computeAvoidanceOffset(
    ax: number,
    az: number,
    dirX: number,
    dirZ: number,
    obsX: number,
    obsZ: number,
    safeRadius: number,
  ): number {
    const dx = obsX - ax;
    const dz = obsZ - az;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.001 || dist > safeRadius * 2.4) return 0;
    const fwdDot = (dx * dirX + dz * dirZ) / dist;
    if (fwdDot < 0.15) return 0;
    const lateral = -dx * dirZ + dz * dirX;
    if (Math.abs(lateral) > safeRadius) return 0;
    const strength = (1 - Math.abs(lateral) / safeRadius) * (1 - dist / (safeRadius * 2.4));
    return lateral >= 0 ? -strength : strength;
  }
}

/**
 * Rolling displacement tracker to detect wedged/stuck AI agents and trigger discrete recovery.
 */
export class StuckAgentTracker {
  private lastPositions = new Map<string, { x: number; z: number; stuckSec: number }>();

  public checkStuck(id: string, x: number, z: number, expectedMoving: boolean, dt: number): boolean {
    let entry = this.lastPositions.get(id);
    if (!entry) {
      entry = { x, z, stuckSec: 0 };
      this.lastPositions.set(id, entry);
      return false;
    }

    if (!expectedMoving) {
      entry.x = x;
      entry.z = z;
      entry.stuckSec = 0;
      return false;
    }

    const moved = Math.hypot(x - entry.x, z - entry.z);
    if (moved < 0.45) {
      entry.stuckSec += dt;
      if (entry.stuckSec > 3.6) {
        entry.stuckSec = 0;
        entry.x = x;
        entry.z = z;
        return true;
      }
    } else {
      entry.x = x;
      entry.z = z;
      entry.stuckSec = 0;
    }
    return false;
  }
}
