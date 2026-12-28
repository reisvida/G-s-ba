import { CityAuditResult, OsmCompactDataset, RealCityModel, RealCustomerHouse, RealRoadSegment } from './osmTypes';
import { loadVistaAlegreOsmData, loadVistaAlegreOsmSync, OsmLoadSource } from './osmDataLoader';
import { RealRoadGraph } from './roadGraph';
import { RealCityCollisionSystem } from './spatialCollision';
import { buildRealCityScene, BuiltRealCityScene } from './realCityBuilder';
import { isAuditUrlEnabled, mountAuditOverlay, runCityAudit } from './auditCity';
import type { WorldPOI } from '../types/game';

/**
 * Coordinates the real Vista Alegre OSM city lifecycle:
 * synchronous frame-1 startup via cached/embedded OSM data + optional async refresh,
 * graph building, collision pruning, 3D scene creation, routing, address generation,
 * minimap synchronization, and fallback safety.
 */
export class RealCityManager {
  private static instance: RealCityManager | null = null;

  public isLoaded = false;
  public loadSource: OsmLoadSource = 'fallback_procedural';
  public cityModel: RealCityModel | null = null;
  public builtScene: BuiltRealCityScene | null = null;
  public roadGraph = new RealRoadGraph();
  public collisionSystem = new RealCityCollisionSystem();
  public auditResult: CityAuditResult | null = null;
  private loadPromise: Promise<boolean> | null = null;

  public static getInstance(): RealCityManager {
    if (!RealCityManager.instance) {
      RealCityManager.instance = new RealCityManager();
    }
    return RealCityManager.instance;
  }

  /**
   * Synchronous initialization for immediate Frame #1 mounting (zero race condition).
   */
  public initializeSync(): boolean {
    if (this.isLoaded) return true;
    const { data, source } = loadVistaAlegreOsmSync();
    if (!data) {
      this.loadSource = 'fallback_procedural';
      this.auditResult = runCityAudit(null, this.roadGraph, this.collisionSystem, undefined, 'fallback_procedural');
      return false;
    }
    return this.mountDataset(data, source);
  }

  public async initialize(): Promise<boolean> {
    if (this.isLoaded) return true;
    if (this.loadPromise) return this.loadPromise;

    this.loadPromise = (async () => {
      try {
        const { data, source } = await loadVistaAlegreOsmData();
        if (!data || !data.roads || !data.buildings) {
          console.warn('[RealCityManager] OSM data unavailable, activating procedural fallback.');
          this.loadSource = 'fallback_procedural';
          this.auditResult = runCityAudit(null, this.roadGraph, this.collisionSystem, undefined, 'fallback_procedural');
          return false;
        }
        return this.mountDataset(data, source);
      } catch (err) {
        console.error('[RealCityManager] Error initializing real city:', err);
        this.loadSource = 'fallback_procedural';
        this.auditResult = runCityAudit(null, this.roadGraph, this.collisionSystem, undefined, 'fallback_procedural');
        return false;
      }
    })();

    return this.loadPromise;
  }

  private mountDataset(data: OsmCompactDataset, source: OsmLoadSource): boolean {
    const graphResult = this.roadGraph.buildFromOsm(data);
    const collisionResult = this.collisionSystem.init(data, graphResult.segments);
    this.builtScene = buildRealCityScene(data, this.roadGraph, this.collisionSystem);

    const bounds = {
      minX: -580,
      maxX: 580,
      minZ: -580,
      maxZ: 580,
    };

    this.cityModel = {
      dataset: data,
      roads: graphResult.segments,
      mainRoads: graphResult.mainSegments,
      buildings: collisionResult.validBuildings,
      removedOverlapsCount: collisionResult.removedOverlapsCount,
      shrunkBuildingsCount: collisionResult.shrunkBuildingsCount,
      customers: this.builtScene.customers,
      reachableCustomersCount: this.builtScene.reachableCustomersCount,
      totalCandidateCustomersCount: this.builtScene.totalCandidateCustomersCount,
      nodesMap: graphResult.nodesMap,
      largestComponentNodeIds: graphResult.largestComponentNodeIds,
      totalComponentsCount: graphResult.componentsCount,
      depotPos: this.builtScene.depotPos,
      spawnPos: this.builtScene.spawnPos,
      attribution: '© OpenStreetMap contributors · ODbL',
      bounds,
    };

    this.loadSource = source;
    this.isLoaded = true;

    this.auditResult = runCityAudit(
      this.cityModel,
      this.roadGraph,
      this.collisionSystem,
      { calls: this.builtScene.drawCallsEstimate, triangles: 0, fps: 60 },
      source,
    );

    console.log(
      `[RealCityManager] Vista Alegre OSM mounted (${this.cityModel.buildings.length} buildings, ${this.cityModel.mainRoads.length} main segments, ${this.cityModel.customers.length} reachable customers, source: ${source}).`,
    );
    return true;
  }

  public refreshLiveAuditMetrics(calls: number, triangles: number, fps: number): void {
    if (!this.auditResult) return;
    this.auditResult.performance.drawCalls = calls;
    this.auditResult.performance.triangles = triangles;
    this.auditResult.performance.estimatedFps = fps;
    this.auditResult.performance.drawCallsTargetMet = calls < 300;
    if (isAuditUrlEnabled()) {
      mountAuditOverlay(this.auditResult);
    }
  }

  public isRealCityActive(): boolean {
    return this.isLoaded && Boolean(this.cityModel && this.builtScene);
  }

  public isFallbackActive(): boolean {
    return !this.isRealCityActive();
  }

  public getRoadGraph(): RealRoadGraph {
    return this.roadGraph;
  }

  public getCollisionSystem(): RealCityCollisionSystem {
    return this.collisionSystem;
  }

  public getCustomerHouses(): RealCustomerHouse[] {
    return this.builtScene?.customers ?? [];
  }

  public getRealPois(): WorldPOI[] {
    return this.builtScene?.realPois ?? [];
  }

  public getStreetNameAt(x: number, z: number): string {
    if (this.isRealCityActive()) {
      return this.roadGraph.getStreetNameAt(x, z);
    }
    return '';
  }

  public findGpsRoutePoints(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
  ): [number, number][] {
    if (this.isRealCityActive()) {
      return this.roadGraph.findPathPoints(fromX, fromZ, toX, toZ);
    }
    return [
      [fromX, fromZ],
      [toX, toZ],
    ];
  }

  public getMinimapRoads(): RealRoadSegment[] {
    if (this.isRealCityActive() && this.cityModel) {
      return this.cityModel.roads;
    }
    return [];
  }

  public getAttribution(): string {
    return '© OpenStreetMap contributors · ODbL';
  }
}
