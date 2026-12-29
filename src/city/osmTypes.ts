/**
 * Schema types for the Barra Mansa + Vista Alegre OSM / Overpass dataset
 * and processed runtime city structures.
 */

export interface OsmMeta {
  center: [number, number];
  bbox: [number, number, number, number];
  area: string;
  attribution: string;
  source: string;
  date: string;
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
}

// [name, type, width, lanes, points: [x, z][], isBridge?]
export type OsmRoadTuple = [string, string, number, number, [number, number][], boolean?];

// [height, levels, points: [x, z][], addrStreet?, addrHouseNumber?]
export type OsmBuildingTuple = [number, number, [number, number][], string?, string?];

// [kind, name, points: [x, z][], widthMeters?]
export type OsmAreaTuple = [string, string, [number, number][], number?];

// [x, z]
export type OsmTreeTuple = [number, number];

// [name, category, x, z]
export type OsmPoiTuple = [string, string, number, number];

export interface OsmCompactDataset {
  meta: OsmMeta;
  roads: OsmRoadTuple[];
  buildings: OsmBuildingTuple[];
  areas: OsmAreaTuple[];
  trees?: OsmTreeTuple[];
  pois?: OsmPoiTuple[];
}

export interface RealRoadSegment {
  id: string;
  name: string;
  type: string;
  width: number;
  lanes: number;
  isBridge?: boolean;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  length: number;
}

export interface RealBuilding {
  id: string;
  glbId: string;
  filePath: string;
  points: [number, number][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
  height: number;
  baseY: number;
  topY: number;
  yaw: number;
  scale: number;
  streetName: string;
  doorNumber: number;
  addrStreet?: string;
  addrHouseNumber?: string;
  isCommercial: boolean;
}

export interface RealCustomerHouse {
  id: string;
  buildingId: string;
  clientName: string;
  streetName: string;
  doorNumber: number;
  address: string;
  district: 'centro' | 'vila_nova' | 'jardim' | 'industrial' | 'morro';
  districtLabel: string;
  dropX: number;
  dropZ: number;
  accessNodeId: string;
  crossesBridge?: boolean;
}

export interface CityGraphNode {
  id: string;
  x: number;
  z: number;
  edges: { toId: string; cost: number; roadName: string; isBridge?: boolean }[];
  isBridge?: boolean;
}

export interface RealCityModel {
  dataset: OsmCompactDataset;
  roads: RealRoadSegment[];
  mainRoads: RealRoadSegment[]; // in largest connected component
  buildings: RealBuilding[];
  removedOverlapsCount: number;
  shrunkBuildingsCount: number;
  customers: RealCustomerHouse[];
  reachableCustomersCount: number;
  totalCandidateCustomersCount: number;
  nodesMap: Map<string, CityGraphNode>;
  largestComponentNodeIds: Set<string>;
  totalComponentsCount: number;
  depotPos: { x: number; z: number; yaw: number; streetName: string };
  spawnPos: { x: number; z: number; yaw: number; streetName: string };
  attribution: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  elevationSource: string;
  bridgesCount: number;
}

export interface CityAuditResult {
  osmLoaded: boolean;
  source: 'overpass' | 'local' | 'remote' | 'cache' | 'embedded' | 'fallback_procedural';
  totalOsmRoads: number;
  totalOsmBuildings: number;
  removedBuildingOverlaps: number;
  shrunkBuildingsCount: number;
  renderedBuildingsCount: number;
  roadGraphNodesCount: number;
  roadGraphEdgesCount: number;
  connectedComponentsCount: number;
  largestComponentNodes: number;
  largestComponentPct: number;
  bridgeSegmentsCount: number;
  reachableCustomersCount: number;
  totalCandidateCustomersCount: number;
  depot: {
    x: number;
    z: number;
    streetName: string;
    onAsphalt: boolean;
    insideBuilding: boolean;
    insideRiver: boolean;
  };
  routesTest: {
    toNwQuadrant: { ok: boolean; lengthMeters: number; target: string; crossesRiverWithoutBridge: boolean };
    toNeQuadrant: { ok: boolean; lengthMeters: number; target: string; crossesRiverWithoutBridge: boolean };
    toSwQuadrant: { ok: boolean; lengthMeters: number; target: string; crossesRiverWithoutBridge: boolean };
    toSeQuadrant: { ok: boolean; lengthMeters: number; target: string; crossesRiverWithoutBridge: boolean };
    toCristianoAvenue: { ok: boolean; lengthMeters: number; target: string };
    toBeiraRioAvenue: { ok: boolean; lengthMeters: number; target: string };
    toTancredoNevesAvenue: { ok: boolean; lengthMeters: number; target: string };
  };
  simulatedDelivery: {
    orderGenerated: boolean;
    clientAddress: string;
    routeExists: boolean;
    routeLengthMeters: number;
    dropAccessible: boolean;
    completed: boolean;
  };
  performance: {
    estimatedFps: number;
    drawCalls: number;
    triangles: number;
    drawCallsTargetMet: boolean;
  };
  warningsCount: number;
  warningsList: string[];
}
