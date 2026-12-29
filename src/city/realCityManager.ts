import type { SharedGlbAssetLoader } from './glbBuildingCatalog';
import { GLB_BUILDING_CATALOG } from './glbBuildingCatalog';
import {
  applyRoadCorridorFlattening,
  buildElevationModel,
  ElevationModel,
  loadBarraMansaElevation,
} from './elevationLoader';
import {
  CityAuditResult,
  OsmCompactDataset,
  RealCityModel,
  RealCustomerHouse,
  RealRoadSegment,
} from './osmTypes';
import { loadVistaAlegreOsmData, OsmLoadSource } from './osmDataLoader';
import { RealRoadGraph } from './roadGraph';
import { RealCityCollisionSystem } from './spatialCollision';
import {
  buildRealCityScene,
  BuiltRealCityScene,
  getBarraMansaDistrictInfo,
} from './realCityBuilder';
import { isAuditUrlEnabled, mountAuditOverlay, runCityAudit } from './auditCity';
import type { WorldPOI } from '../types/game';

/**
 * Coordinates the Barra Mansa + Vista Alegre real 3D city lifecycle:
 * OSM Overpass -> Real Elevation (Terrarium / Open-Meteo / Flat fallback) ->
 * Graph + River/Bridges -> GLB Anchor Placement & OBB Collision -> Chunked Roads + Instanced CC0 GLBs.
 */
export class RealCityManager {
  private static instance: RealCityManager | null = null;

  public isLoaded = false;
  public loadSource: OsmLoadSource = 'fallback_procedural';
  public cityModel: RealCityModel | null = null;
  public builtScene: BuiltRealCityScene | null = null;
  public elevationModel: ElevationModel | null = null;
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

  public async initialize(
    onProgress?: (pct: number, label: string) => void,
    sharedGlbLoader?: SharedGlbAssetLoader,
  ): Promise<boolean> {
    if (this.isLoaded) {
      onProgress?.(100, 'Barra Mansa pronta!');
      return true;
    }
    if (this.loadPromise) return this.loadPromise;

    this.loadPromise = (async () => {
      try {
        onProgress?.(6, 'Iniciando mapa 3D de Barra Mansa…');
        // Preload CC0 residential/commercial GLBs in parallel with OSM + elevation fetch (deduplicated)
        if (sharedGlbLoader) {
          GLB_BUILDING_CATALOG.forEach((s) => {
            void sharedGlbLoader.loadAsset(s.kitAssetId).catch(() => {});
          });
        }

        const [{ data, source }, elevRes] = await Promise.all([
          loadVistaAlegreOsmData(onProgress),
          loadBarraMansaElevation(onProgress),
        ]);

        if (!data || !data.roads || !data.buildings) {
          console.warn('[RealCityManager] OSM data unavailable, activating procedural fallback.');
          this.loadSource = 'fallback_procedural';
          this.auditResult = runCityAudit(null, this.roadGraph, this.collisionSystem, undefined, 'fallback_procedural');
          onProgress?.(100, 'Modo alternativo pronto');
          return false;
        }

        onProgress?.(74, 'Processando relevo, rio e pontes…');
        const riverPolys = data.areas
          .filter((a) => a[0] === 'river' && a[2].length >= 2)
          .map((a) => ({ pts: a[2], width: a[3] && a[3] > 0 ? a[3] : 24 }));
        const elevation = buildElevationModel(elevRes.grid, elevRes.cached, riverPolys);

        onProgress?.(86, 'Posicionando casas e comércios 3D…');
        const ok = await this.mountDataset(data, source, elevation, sharedGlbLoader);
        onProgress?.(100, 'Barra Mansa 3D carregada!');
        return ok;
      } catch (err) {
        console.error('[RealCityManager] Error initializing real city:', err);
        this.loadSource = 'fallback_procedural';
        this.auditResult = runCityAudit(null, this.roadGraph, this.collisionSystem, undefined, 'fallback_procedural');
        onProgress?.(100, 'Modo alternativo pronto');
        return false;
      }
    })();

    return this.loadPromise;
  }

  private async mountDataset(
    data: OsmCompactDataset,
    source: OsmLoadSource,
    elevation: ElevationModel,
    sharedGlbLoader?: SharedGlbAssetLoader,
  ): Promise<boolean> {
    const graphResult = this.roadGraph.buildFromOsm(data);
    if (graphResult.mainSegments.length < 15 || graphResult.nodesMap.size < 12) {
      console.warn('[RealCityManager] Grafo OSM insuficiente — mantendo fallback procedural.');
      this.loadSource = 'fallback_procedural';
      return false;
    }

    const flattenedElevation = applyRoadCorridorFlattening(elevation, graphResult.segments);
    this.elevationModel = flattenedElevation;
    const collisionResult = this.collisionSystem.init(data, graphResult.segments, flattenedElevation);
    const built = await buildRealCityScene(
      data,
      this.roadGraph,
      this.collisionSystem,
      flattenedElevation,
      sharedGlbLoader,
    );
    if (built.customers.length < 4) {
      console.warn('[RealCityManager] Poucos clientes alcançáveis no grafo OSM — mantendo fallback.');
      built.dispose();
      this.loadSource = 'fallback_procedural';
      return false;
    }

    this.builtScene = built;

    const bounds = data.meta.bounds ?? {
      minX: -760,
      maxX: 2860,
      minZ: -380,
      maxZ: 3740,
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
      attribution: 'Barra Mansa • © OpenStreetMap',
      bounds,
      elevationSource: `${elevation.source}${elevation.cached ? ' (cache)' : ''}`,
      bridgesCount: graphResult.bridgesCount,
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
      `[RealCityManager] Barra Mansa OSM mounted (${this.cityModel.buildings.length} GLB buildings across ${built.loadedGlbPrototypes} models, ${this.cityModel.mainRoads.length} main segments, ${graphResult.bridgesCount} bridge segs, ${this.cityModel.customers.length} customers, source: ${source}, elev: ${this.cityModel.elevationSource}).`,
    );
    return true;
  }

  public dispose(): void {
    this.builtScene?.dispose();
    this.builtScene = null;
    this.cityModel = null;
    this.isLoaded = false;
    this.loadPromise = null;
  }

  public refreshLiveAuditMetrics(calls: number, triangles: number, fps: number): void {
    if (!this.auditResult) return;
    this.auditResult.performance.drawCalls = calls;
    this.auditResult.performance.triangles = triangles;
    this.auditResult.performance.estimatedFps = fps;
    this.auditResult.performance.drawCallsTargetMet = calls < 200;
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

  public getSurfaceY(x: number, z: number): number {
    if (this.builtScene) {
      return this.builtScene.getSurfaceY(x, z);
    }
    if (this.elevationModel) {
      return this.elevationModel.sampleTerrainY(x, z) + 0.16;
    }
    return 0.16;
  }

  public getSurfaceNormal(x: number, z: number): [number, number, number] {
    if (this.roadGraph.isPointOnBridge(x, z)) {
      return [0, 1, 0];
    }
    if (this.elevationModel) {
      return this.elevationModel.sampleNormal(x, z);
    }
    return [0, 1, 0];
  }

  public getDistanceToRiver(x: number, z: number): number {
    return this.collisionSystem.getDistanceToRiver(x, z);
  }

  public isInsideRiverWater(x: number, z: number): boolean {
    if (this.roadGraph.isPointOnBridge(x, z)) return false;
    return this.collisionSystem.isInsideRiverWater(x, z);
  }

  public doesRouteCrossBridge(points: [number, number][]): boolean {
    return this.roadGraph.doesRouteCrossBridge(points);
  }

  public getDistrictAt(x: number, z: number): {
    district: RealCustomerHouse['district'];
    label: string;
  } {
    return getBarraMansaDistrictInfo(x, z);
  }

  public getWorldBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    return (
      this.cityModel?.bounds ?? {
        minX: -760,
        maxX: 2860,
        minZ: -380,
        maxZ: 3740,
      }
    );
  }

  public getCustomerHouses(): RealCustomerHouse[] {
    return this.builtScene?.customers ?? [];
  }

  public getRealPois(): WorldPOI[] {
    return this.builtScene?.realPois ?? [];
  }

  public getDepotPos(): { x: number; z: number; yaw: number; streetName: string } | null {
    return this.builtScene?.depotPos ?? null;
  }

  public getSpawnPos(): { x: number; z: number; yaw: number; streetName: string } | null {
    return this.builtScene?.spawnPos ?? null;
  }

  public snapToNearestRoad(
    x: number,
    z: number,
  ): { x: number; z: number; yaw: number; streetName: string; dist: number; width: number } | null {
    if (!this.isRealCityActive()) return null;
    return this.roadGraph.snapToNearestRoad(x, z, true);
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
    return this.findGpsRoutePointsWithLength(fromX, fromZ, toX, toZ).points;
  }

  public findGpsRoutePointsWithLength(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
  ): { points: [number, number][]; lengthMeters: number; found: boolean; crossesBridge: boolean } {
    if (this.isRealCityActive()) {
      const raw = this.roadGraph.findPathPointsWithLength(fromX, fromZ, toX, toZ);
      const safePoints = this.collisionSystem.sanitizeRoute(raw.points, this.roadGraph);
      let lengthMeters = 0;
      for (let i = 0; i < safePoints.length - 1; i++) {
        lengthMeters += Math.hypot(
          safePoints[i + 1][0] - safePoints[i][0],
          safePoints[i + 1][1] - safePoints[i][1],
        );
      }
      return {
        points: safePoints,
        lengthMeters: Number(lengthMeters.toFixed(1)),
        found: raw.found,
        crossesBridge: this.roadGraph.doesRouteCrossBridge(safePoints),
      };
    }
    return {
      points: [
        [fromX, fromZ],
        [toX, toZ],
      ],
      lengthMeters: Math.hypot(toX - fromX, toZ - fromZ),
      found: false,
      crossesBridge: false,
    };
  }

  public getMinimapRoads(): RealRoadSegment[] {
    if (this.isRealCityActive() && this.cityModel) {
      return this.cityModel.roads;
    }
    return [];
  }

  public getMinimapData(): {
    roads: { x1: number; z1: number; x2: number; z2: number; width: number; isBridge?: boolean; surface?: string }[];
    areas: { kind: string; name: string; pts: [number, number][] }[];
    depotPos: { x: number; z: number } | null;
    pois: { type: string; name: string; x: number; z: number }[];
  } {
    if (!this.isRealCityActive() || !this.cityModel) {
      return { roads: [], areas: [], depotPos: null, pois: [] };
    }
    return {
      roads: this.cityModel.roads.map((s) => ({
        x1: s.x1,
        z1: s.z1,
        x2: s.x2,
        z2: s.z2,
        width: s.width,
        isBridge: s.isBridge,
        surface: s.type === 'footway' || s.type === 'path' ? 'alley' : 'asphalt',
      })),
      areas: this.cityModel.dataset.areas.map((a) => ({
        kind: a[0],
        name: a[1],
        pts: a[2],
      })),
      depotPos: { x: this.cityModel.depotPos.x, z: this.cityModel.depotPos.z },
      pois: (this.builtScene?.realPois ?? []).map((p) => ({
        type: p.type,
        name: p.name,
        x: p.x,
        z: p.z,
      })),
    };
  }

  public getAttribution(): string {
    return 'Barra Mansa • © OpenStreetMap';
  }
}
