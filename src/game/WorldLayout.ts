import { DistrictId, MissionType, WorldPOI } from '../types/game';

export interface RoadSegment {
  id: string;
  name: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
  surface: 'asphalt' | 'dirt' | 'alley';
  hasSidewalk: boolean;
  speedLimit: number;
  district: DistrictId;
}

export interface CityLandmark {
  id: string;
  name: string;
  shortLabel: string;
  kind: 'plaza' | 'church' | 'school' | 'bus_stop' | 'bridge';
  x: number;
  z: number;
  radius?: number;
}

export const CITY_PARK_RECT = {
  x: -6,
  z: -12,
  w: 36,
  d: 32,
  name: 'Praça da Matriz',
} as const;

export const CITY_LANDMARKS: CityLandmark[] = [
  { id: 'lm_praca', name: 'Praça da Matriz', shortLabel: 'Praça', kind: 'plaza', x: -6, z: -12, radius: 18 },
  { id: 'lm_igreja', name: 'Igreja São Jorge', shortLabel: 'Igreja', kind: 'church', x: -34, z: -12, radius: 9 },
  { id: 'lm_escola', name: 'Escola Municipal Castro Alves', shortLabel: 'Escola', kind: 'school', x: 18, z: 114, radius: 14 },
  { id: 'lm_bus_1', name: 'Ponto de Ônibus · Rua das Flores', shortLabel: 'Ônibus', kind: 'bus_stop', x: -74, z: 46.8 },
  { id: 'lm_bus_2', name: 'Ponto de Ônibus · Av. Central', shortLabel: 'Ônibus', kind: 'bus_stop', x: -34, z: -67.2 },
  { id: 'lm_bus_3', name: 'Ponto de Ônibus · Praça da Matriz', shortLabel: 'Ônibus', kind: 'bus_stop', x: 10, z: -53.2 },
  { id: 'lm_ponte', name: 'Ponte Rio Azul', shortLabel: 'Ponte', kind: 'bridge', x: 310, z: -60, radius: 22 },
  { id: 'lm_ponte_nova', name: 'Ponte Nova Esperança', shortLabel: 'Ponte N.', kind: 'bridge', x: 310, z: 140, radius: 22 },
  { id: 'lm_passarela', name: 'Passarela BR-116', shortLabel: 'Passarela', kind: 'bridge', x: 240, z: -10, radius: 10 },
  { id: 'lm_mercado', name: 'Mercado Municipal', shortLabel: 'Mercado', kind: 'plaza', x: -16, z: -112, radius: 12 },
  { id: 'lm_super', name: 'Supermercado Bom Preço', shortLabel: 'Mercado', kind: 'plaza', x: 96, z: -108, radius: 11 },
  { id: 'lm_farmacia', name: 'Farmácia Popular 24h', shortLabel: 'Farmácia', kind: 'bus_stop', x: -82, z: -16 },
  { id: 'lm_padaria', name: 'Padaria Pão Dourado', shortLabel: 'Padaria', kind: 'bus_stop', x: -82, z: 24 },
];

export interface CustomerHouse {
  id: string;
  name: string; // e.g., "Casa da Dona Maria" or "Restaurante Sabor Brasil"
  clientName: string;
  address: string;
  district: DistrictId;
  buildingType: 'casa' | 'sobrado' | 'comercio' | 'restaurante' | 'mansao';
  houseX: number;
  houseZ: number;
  yaw: number; // facing toward road
  dropX: number; // road-side dropoff point
  dropZ: number;
  wallColor: number;
  preferredMissionTypes: MissionType[];
  isNarrowAlley?: boolean;
}

export interface BuildingBlock {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  yaw: number;
  style: 'casa' | 'sobrado' | 'loja' | 'galpao' | 'predio' | 'mansao';
  wallColor: number;
  roofColor: number;
  hasWaterTank: boolean;
  signText?: string;
}

export interface SpeedBump {
  x: number;
  z: number;
  yaw: number;
  width: number;
}

export const WORLD_HALF_SIZE = 420;

// Canonical player & starter vehicle spawn: directly on paved Rua das Flores
// facing East (+X) toward Av. Brasil, shops, houses, poles, trees & traffic.
export const DEPOT_SPAWN_X = -114;
export const DEPOT_SPAWN_Z = 42.2;
export const DEPOT_SPAWN_YAW = Math.PI / 2;

// Depósito São Jorge covered garage bay where starter utility pickup ("Picape Sol 1.8 Carga") parks
export const DEPOT_GARAGE_X = -103.5;
export const DEPOT_GARAGE_Z = 52.5;
export const DEPOT_GARAGE_YAW = 0;

export interface PlayableRamp {
  id: string;
  x: number;
  z: number;
  length: number;
  width: number;
  height: number;
  yaw: number; // direction ascending (+local Z)
  surface: 'concrete' | 'dirt';
}

export const PLAYABLE_RAMPS: PlayableRamp[] = [
  // Fun dirt jump ramp in Morro da Esperança outer trail
  { id: 'ramp_morro_1', x: -310, z: -20, length: 9, width: 5.2, height: 1.65, yaw: 0, surface: 'dirt' },
  // Industrial yard concrete loading ramp
  { id: 'ramp_ind_1', x: 118, z: 192, length: 10, width: 5.5, height: 1.45, yaw: Math.PI / 2, surface: 'concrete' },
  // Outer highway shoulder ramp near East district
  { id: 'ramp_rodovia_1', x: 249, z: 85, length: 11, width: 5.0, height: 1.6, yaw: Math.PI, surface: 'concrete' },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Deterministic FastNoise-style 2D value noise & fractal Brownian motion (fBM)
function hash2D(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return norm > 0 ? sum / norm : 0;
}

function rampHeightAt(x: number, z: number): number {
  let extra = 0;
  for (let i = 0; i < PLAYABLE_RAMPS.length; i++) {
    const r = PLAYABLE_RAMPS[i];
    const dx = x - r.x;
    const dz = z - r.z;
    const c = Math.cos(-r.yaw);
    const s = Math.sin(-r.yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) <= r.width * 0.5 && Math.abs(lz) <= r.length * 0.5) {
      const t = (lz + r.length * 0.5) / r.length; // 0 at base -> 1 at lip
      const h = t < 0.85 ? (t / 0.85) * r.height : r.height * (1 - (t - 0.85) / 0.15);
      if (h > extra) extra = h;
    }
  }
  return extra;
}

/**
 * Continuous seeded heightfield for the entire open world (Terrain3D / FastNoise equiv.).
 * Main urban grid stays smoothly flat (y = 0) so roads never float or sink;
 * Morro da Esperanca rises with organic fBM undulation up to ~12.5m;
 * outer perimeter hills frame the horizon naturally; playable ramps add elevation.
 */
export function groundHeightAt(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  // Morro da Esperanca hill (x < -150, z < 20)
  const hillWest = smoothstep(-152, -235, x);
  const hillNorth = smoothstep(25, -75, z);
  const hillSouthFade = 1 - smoothstep(-290, -370, z);
  const morroMask = hillWest * hillNorth * hillSouthFade;
  const morroNoise = (fbm2D(x * 0.016, z * 0.016, 3) - 0.5) * 3.2;
  const morroElevation = morroMask * Math.max(0, 11.2 + morroNoise);

  // Gentle outer horizon hills beyond playable road ring (|x| > 335 or |z| > 335)
  const outerX = smoothstep(335, 480, Math.abs(x));
  const outerZ = smoothstep(335, 480, Math.abs(z));
  const outerFbm = fbm2D(x * 0.011 + 17.3, z * 0.011 - 9.1, 3);
  const outerElevation = Math.max(outerX, outerZ) * (outerFbm * 22 + 5);

  return morroElevation + outerElevation + rampHeightAt(x, z);
}

/**
 * Checks if a saved or requested spawn point is safely inside the populated city
 * and near a paved road/depot (prevents spawning on empty green outer terrain).
 */
export function isValidCitySpawn(
  x: number,
  z: number,
  inRiverCheck?: (px: number, pz: number, pad?: number) => boolean,
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (Math.abs(x) > 340 || Math.abs(z) > 315) return false;
  if (inRiverCheck && inRiverCheck(x, z, 3.0)) return false;

  // Allow Depósito São Jorge plaza, garage bay & surrounding yard
  if (Math.hypot(x - -124, z - 88) < 28) return true;
  if (Math.hypot(x - DEPOT_GARAGE_X, z - DEPOT_GARAGE_Z) < 12) return true;

  // Must be within 24m of a city road segment so player never wakes up in an empty field
  for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
    const s = ROAD_SEGMENTS[i];
    const dx = s.x2 - s.x1;
    const dz = s.z2 - s.z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq === 0) continue;
    const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (z - s.z1) * dz) / lenSq));
    const px = s.x1 + t * dx;
    const pz = s.z1 + t * dz;
    const maxDist = s.width * 0.5 + 20;
    if ((x - px) * (x - px) + (z - pz) * (z - pz) <= maxDist * maxDist) {
      return true;
    }
  }
  return false;
}

/**
 * Returns approximate terrain normal for vehicle pitch/roll alignment on slopes.
 */
export function groundNormalAt(
  x: number,
  z: number,
  out: { x: number; y: number; z: number },
): void {
  const eps = 1.2;
  const hL = groundHeightAt(x - eps, z);
  const hR = groundHeightAt(x + eps, z);
  const hD = groundHeightAt(x, z - eps);
  const hU = groundHeightAt(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  out.x = nx / len;
  out.y = ny / len;
  out.z = nz / len;
}

export function getDistrictAt(x: number, z: number): DistrictId {
  if (x >= 205) return 'rodovia';
  if (x < -145 && z < 20) return 'morro';
  if (x >= 30 && z < -120) return 'jardim';
  if (x >= 45 && z >= 80) return 'industrial';
  if (x >= -145 && x < 145 && z >= -130 && z < 35) return 'centro';
  return 'vila_nova';
}

/**
 * Returns the fictional Brazilian street name closest to (x, z),
 * synced with the exact same ROAD_SEGMENTS and CITY_PARK_RECT data used by 3D world & maps.
 */
export function getStreetNameAt(x: number, z: number): string {
  if (
    Math.abs(x - CITY_PARK_RECT.x) <= CITY_PARK_RECT.w * 0.55 &&
    Math.abs(z - CITY_PARK_RECT.z) <= CITY_PARK_RECT.d * 0.55
  ) {
    return CITY_PARK_RECT.name;
  }

  let bestName = '';
  let bestDist = Infinity;
  for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
    const s = ROAD_SEGMENTS[i];
    const dx = s.x2 - s.x1;
    const dz = s.z2 - s.z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq === 0) continue;
    const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (z - s.z1) * dz) / lenSq));
    const px = s.x1 + t * dx;
    const pz = s.z1 + t * dz;
    const dist = Math.hypot(x - px, z - pz) - s.width * 0.35;
    if (dist < bestDist) {
      bestDist = dist;
      bestName = s.name;
    }
  }
  if (bestDist <= 28 && bestName) return bestName;
  const distId = getDistrictAt(x, z);
  const fallbacks: Record<DistrictId, string> = {
    vila_nova: 'Vila Nova',
    centro: 'Centro Comercial',
    morro: 'Morro da Esperança',
    industrial: 'Distrito Industrial',
    rodovia: 'Rodovia BR-116',
    jardim: 'Jardim Imperial',
  };
  return fallbacks[distId];
}

/**
 * Detects whether a 2D position is over asphalt, dirt road, alley, or off-road terrain.
 */
export function getSurfaceAt(x: number, z: number): 'asphalt' | 'dirt' | 'alley' | 'terrain' {
  for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
    const s = ROAD_SEGMENTS[i];
    const dx = s.x2 - s.x1;
    const dz = s.z2 - s.z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq === 0) continue;
    const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (z - s.z1) * dz) / lenSq));
    const projX = s.x1 + t * dx;
    const projZ = s.z1 + t * dz;
    const distSq = (x - projX) * (x - projX) + (z - projZ) * (z - projZ);
    const halfW = s.width * 0.5 + 0.3;
    if (distSq <= halfW * halfW) {
      return s.surface;
    }
  }
  return 'terrain';
}

/**
 * Calculates industrial smog and fuel haze intensity (0.0 to 1.0) based on proximity
 * to warehouses, factories, gas stations, and logistics distribution hubs.
 */
export function getSmogFactorAt(x: number, z: number): number {
  let factor = 0;

  // 1. Warehouse & Industrial District (Distrito Industrial & Galpões)
  if (x >= 35 && z >= 45) {
    const indDist = Math.hypot(x - 135, z - 165);
    const indFactor = Math.max(0, 1 - indDist / 150);
    factor = Math.max(factor, 0.45 + indFactor * 0.55);
  }

  // 2. Gas Stations, Main Depot & Workshops
  const smogZones = [
    { x: -24, z: 66, radius: 46 }, // Posto PetroBrasil Vila Nova
    { x: 214, z: -105, radius: 52 }, // Auto Posto Rodovia BR-116
    { x: -124, z: 88, radius: 48 }, // Depósito São Jorge (Matriz)
    { x: 184, z: 196, radius: 60 }, // Atacadão do Gás / Envase
    { x: 78, z: 166, radius: 48 }, // Oficina Mecânica Diesel
    { x: -124, z: 164, radius: 40 }, // Oficina Mecânica Beto
  ];

  for (let i = 0; i < smogZones.length; i++) {
    const zone = smogZones[i];
    const dist = Math.hypot(x - zone.x, z - zone.z);
    if (dist < zone.radius) {
      const zFactor = 1 - dist / zone.radius;
      factor = Math.max(factor, zFactor * 0.9);
    }
  }

  return Math.min(1.0, factor);
}

export const ROAD_SEGMENTS: RoadSegment[] = [
  // North-South Avenues
  {
    id: 'ns_terra_oeste',
    name: 'Estrada da Pedreira',
    x1: -310,
    z1: -260,
    x2: -310,
    z2: 140,
    width: 6.5,
    surface: 'dirt',
    hasSidewalk: false,
    speedLimit: 45,
    district: 'morro',
  },
  {
    id: 'ns_serra',
    name: 'Rua da Serra',
    x1: -240,
    z1: -260,
    x2: -240,
    z2: 140,
    width: 8.5,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 40,
    district: 'morro',
  },
  // Narrow Alley (Beco) in Morro
  {
    id: 'ns_beco_esperanca',
    name: 'Beco da Esperança',
    x1: -200,
    z1: -260,
    x2: -200,
    z2: -60,
    width: 3.3,
    surface: 'alley',
    hasSidewalk: false,
    speedLimit: 25,
    district: 'morro',
  },
  {
    id: 'ns_sao_jorge',
    name: 'Av. São Jorge',
    x1: -150,
    z1: -260,
    x2: -150,
    z2: 240,
    width: 10,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'vila_nova',
  },
  {
    id: 'ns_deposito_acesso',
    name: 'Acesso ao Depósito',
    x1: -114,
    z1: 40,
    x2: -114,
    z2: 88,
    width: 7,
    surface: 'asphalt',
    hasSidewalk: false,
    speedLimit: 35,
    district: 'vila_nova',
  },
  {
    id: 'ns_brasil',
    name: 'Av. Brasil',
    x1: -50,
    z1: -260,
    x2: -50,
    z2: 240,
    width: 11,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'centro',
  },
  {
    id: 'ns_paulista',
    name: 'Av. Paulista Sul',
    x1: 50,
    z1: -260,
    x2: 50,
    z2: 240,
    width: 11,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'centro',
  },
  {
    id: 'ns_industrial',
    name: 'Av. Industrial',
    x1: 150,
    z1: -260,
    x2: 150,
    z2: 240,
    width: 11,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 60,
    district: 'industrial',
  },
  {
    id: 'ns_mercado',
    name: 'Rua do Mercado',
    x1: 0,
    z1: -260,
    x2: 0,
    z2: 40,
    width: 9,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 40,
    district: 'centro',
  },
  {
    id: 'ns_beira_rio',
    name: 'Av. Beira-Rio',
    x1: 262,
    z1: -160,
    x2: 262,
    z2: 240,
    width: 9,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'rodovia',
  },
  {
    id: 'ns_rodovia',
    name: 'Rodovia BR-116',
    x1: 240,
    z1: -320,
    x2: 240,
    z2: 300,
    width: 15,
    surface: 'asphalt',
    hasSidewalk: false,
    speedLimit: 90,
    district: 'rodovia',
  },

  // East-West Streets
  {
    id: 'ew_ipes',
    name: 'Av. dos Ipês',
    x1: -310,
    z1: -260,
    x2: 240,
    z2: -260,
    width: 10,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'jardim',
  },
  {
    id: 'ew_comercio_norte',
    name: 'Rua do Comércio',
    x1: -240,
    z1: -160,
    x2: 240,
    z2: -160,
    width: 10,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'centro',
  },
  // Narrow Alley (Viela) in Morro
  {
    id: 'ew_viela_ladeira',
    name: 'Viela da Ladeira',
    x1: -240,
    z1: -110,
    x2: -150,
    z2: -110,
    width: 3.3,
    surface: 'alley',
    hasSidewalk: false,
    speedLimit: 25,
    district: 'morro',
  },
  {
    id: 'ew_central',
    name: 'Av. Central',
    x1: -310,
    z1: -60,
    x2: 240,
    z2: -60,
    width: 11,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'centro',
  },
  {
    id: 'ew_ponte_rio',
    name: 'Ponte Rio Azul',
    x1: 240,
    z1: -60,
    x2: 356,
    z2: -60,
    width: 11,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'rodovia',
  },
  {
    id: 'ew_flores',
    name: 'Rua das Flores',
    x1: -240,
    z1: 40,
    x2: 240,
    z2: 40,
    width: 10,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'vila_nova',
  },
  {
    id: 'ew_paz',
    name: 'Rua da Paz',
    x1: -310,
    z1: 140,
    x2: 240,
    z2: 140,
    width: 10,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'vila_nova',
  },
  {
    id: 'ew_ponte_nova',
    name: 'Ponte Nova Esperança',
    x1: 240,
    z1: 140,
    x2: 356,
    z2: 140,
    width: 11,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 50,
    district: 'rodovia',
  },
  {
    id: 'ew_logistica',
    name: 'Av. Logística',
    x1: -150,
    z1: 240,
    x2: 240,
    z2: 240,
    width: 12,
    surface: 'asphalt',
    hasSidewalk: true,
    speedLimit: 60,
    district: 'industrial',
  },
];

export const WORLD_POIS: WorldPOI[] = [
  {
    id: 'poi_depot_main',
    type: 'depot',
    name: 'Depósito São Jorge (Matriz)',
    district: 'vila_nova',
    x: -124,
    z: 88,
    radius: 13,
  },
  {
    id: 'poi_gas_vila',
    type: 'gas_station',
    name: 'Posto PetroBrasil Vila Nova',
    district: 'vila_nova',
    x: -24,
    z: 66,
    radius: 11,
  },
  {
    id: 'poi_gas_rodovia',
    type: 'gas_station',
    name: 'Auto Posto Rodovia BR-116',
    district: 'rodovia',
    x: 214,
    z: -105,
    radius: 12,
  },
  {
    id: 'poi_workshop_vila',
    type: 'workshop',
    name: 'Oficina Mecânica do Beto',
    district: 'vila_nova',
    x: -124,
    z: 164,
    radius: 10,
  },
  {
    id: 'poi_workshop_ind',
    type: 'workshop',
    name: 'Centro Automotivo Diesel',
    district: 'industrial',
    x: 78,
    z: 166,
    radius: 11,
  },
  {
    id: 'poi_wholesale',
    type: 'wholesale',
    name: 'Atacadão do Gás (Envase)',
    district: 'industrial',
    x: 184,
    z: 196,
    radius: 14,
  },
  {
    id: 'poi_radar_1',
    type: 'speed_camera',
    name: 'Radar Av. Brasil (50 km/h)',
    district: 'centro',
    x: -50,
    z: -10,
    radius: 9,
  },
  {
    id: 'poi_radar_2',
    type: 'speed_camera',
    name: 'Radar Av. Central (50 km/h)',
    district: 'centro',
    x: 0,
    z: -60,
    radius: 9,
  },
];

export const CUSTOMER_HOUSES: CustomerHouse[] = [
  // Vila Nova (Starter neighborhood - Lv 1)
  {
    id: 'cust_maria',
    name: 'Casa da Dona Maria',
    clientName: 'Dona Maria Aparecida',
    address: 'Rua das Flores, 118 · Vila Nova',
    district: 'vila_nova',
    buildingType: 'casa',
    houseX: -95,
    houseZ: 22,
    yaw: 0,
    dropX: -95,
    dropZ: 33,
    wallColor: 0xf4a261,
    preferredMissionTypes: ['padrao', 'urgente'],
  },
  {
    id: 'cust_ze',
    name: 'Mercadinho do Zé',
    clientName: 'José Ferreira',
    address: 'Av. Brasil, 240 · Vila Nova',
    district: 'vila_nova',
    buildingType: 'comercio',
    houseX: -72,
    houseZ: 92,
    yaw: Math.PI / 2,
    dropX: -58,
    dropZ: 92,
    wallColor: 0x38bdf8,
    preferredMissionTypes: ['padrao', 'multiplos'],
  },
  {
    id: 'cust_paula',
    name: 'Sobrado da Paula',
    clientName: 'Paula Oliveira',
    address: 'Rua da Paz, 84 · Vila Nova',
    district: 'vila_nova',
    buildingType: 'sobrado',
    houseX: -90,
    houseZ: 122,
    yaw: 0,
    dropX: -90,
    dropZ: 133,
    wallColor: 0xe9c46a,
    preferredMissionTypes: ['padrao', 'urgente'],
  },
  {
    id: 'cust_joao',
    name: 'Casa do Seu João',
    clientName: 'João Batista',
    address: 'Av. São Jorge, 310 · Vila Nova',
    district: 'vila_nova',
    buildingType: 'casa',
    houseX: -170,
    houseZ: 95,
    yaw: Math.PI / 2,
    dropX: -158,
    dropZ: 95,
    wallColor: 0x90be6d,
    preferredMissionTypes: ['padrao', 'chuva'],
  },
  {
    id: 'cust_padaria_vila',
    name: 'Padaria Pão Quente',
    clientName: 'Antônio Padeiro',
    address: 'Rua das Flores, 305 · Vila Nova',
    district: 'vila_nova',
    buildingType: 'restaurante',
    houseX: 8,
    houseZ: 22,
    yaw: 0,
    dropX: 8,
    dropZ: 33,
    wallColor: 0xf97316,
    preferredMissionTypes: ['restaurante', 'multiplos', 'emergencia'],
  },

  // Centro Comercial (Lv 1)
  {
    id: 'cust_sabor_brasil',
    name: 'Restaurante Sabor Brasil',
    clientName: 'Chef Rodrigo',
    address: 'Av. Central, 450 · Centro',
    district: 'centro',
    buildingType: 'restaurante',
    houseX: -5,
    houseZ: -78,
    yaw: 0,
    dropX: -5,
    dropZ: -67,
    wallColor: 0xd92b2b,
    preferredMissionTypes: ['restaurante', 'multiplos', 'urgente'],
  },
  {
    id: 'cust_lanchonete',
    name: 'Lanchonete Praça Sul',
    clientName: 'Camila Santos',
    address: 'Av. Paulista Sul, 190 · Centro',
    district: 'centro',
    buildingType: 'comercio',
    houseX: 30,
    houseZ: -15,
    yaw: Math.PI / 2,
    dropX: 42,
    dropZ: -15,
    wallColor: 0xfacc15,
    preferredMissionTypes: ['padrao', 'urgente'],
  },
  {
    id: 'cust_clinica',
    name: 'Clínica Popular Vida',
    clientName: 'Dra. Helena',
    address: 'Rua do Comércio, 112 · Centro',
    district: 'centro',
    buildingType: 'sobrado',
    houseX: -95,
    houseZ: -142,
    yaw: Math.PI,
    dropX: -95,
    dropZ: -153,
    wallColor: 0xf8fafc,
    preferredMissionTypes: ['emergencia', 'urgente'],
  },
  {
    id: 'cust_churrascaria',
    name: 'Churrascaria Gaúcha',
    clientName: 'Marcos Churrasqueiro',
    address: 'Av. Central, 720 · Centro',
    district: 'centro',
    buildingType: 'restaurante',
    houseX: 98,
    houseZ: -78,
    yaw: 0,
    dropX: 98,
    dropZ: -67,
    wallColor: 0xb45309,
    preferredMissionTypes: ['restaurante', 'multiplos'],
  },

  // Morro da Esperança (Lv 2 - Steep hills, narrow alleys & dirt roads)
  {
    id: 'cust_beco_1',
    name: 'Casa da Tia Neide',
    clientName: 'Tia Neide',
    address: 'Beco da Esperança, 18 · Morro',
    district: 'morro',
    buildingType: 'casa',
    houseX: -214,
    houseZ: -145,
    yaw: Math.PI / 2,
    dropX: -201,
    dropZ: -145,
    wallColor: 0xf43f5e,
    preferredMissionTypes: ['viela', 'padrao'],
    isNarrowAlley: true,
  },
  {
    id: 'cust_beco_2',
    name: 'Bar do Mirante',
    clientName: 'Chico do Morro',
    address: 'Viela da Ladeira, 42 · Morro',
    district: 'morro',
    buildingType: 'comercio',
    houseX: -178,
    houseZ: -124,
    yaw: 0,
    dropX: -178,
    dropZ: -111,
    wallColor: 0x0ea5e9,
    preferredMissionTypes: ['viela', 'urgente'],
    isNarrowAlley: true,
  },
  {
    id: 'cust_morro_topo',
    name: 'Residência Alto da Serra',
    clientName: 'Fernanda Lima',
    address: 'Rua da Serra, 510 · Morro',
    district: 'morro',
    buildingType: 'sobrado',
    houseX: -258,
    houseZ: -195,
    yaw: Math.PI / 2,
    dropX: -245,
    dropZ: -195,
    wallColor: 0xf59e0b,
    preferredMissionTypes: ['distante', 'chuva'],
  },
  {
    id: 'cust_terra_sitio',
    name: 'Chácara Pedra Branca',
    clientName: 'Seu Benedito',
    address: 'Estrada da Pedreira, km 2 · Morro',
    district: 'morro',
    buildingType: 'casa',
    houseX: -328,
    houseZ: -120,
    yaw: Math.PI / 2,
    dropX: -314,
    dropZ: -120,
    wallColor: 0x84cc16,
    preferredMissionTypes: ['distante', 'chuva'],
  },

  // Distrito Industrial & Rodovia (Lv 3)
  {
    id: 'cust_fabrica_doces',
    name: 'Fábrica de Doces Mineira',
    clientName: 'Gerente Roberto',
    address: 'Av. Industrial, 890 · Dist. Industrial',
    district: 'industrial',
    buildingType: 'comercio',
    houseX: 128,
    houseZ: 105,
    yaw: Math.PI / 2,
    dropX: 143,
    dropZ: 105,
    wallColor: 0x64748b,
    preferredMissionTypes: ['multiplos', 'distante'],
  },
  {
    id: 'cust_rest_rodovia',
    name: 'Parada do Caminhoneiro',
    clientName: 'Dona Lúcia',
    address: 'Rodovia BR-116, km 14 · Rodovia',
    district: 'rodovia',
    buildingType: 'restaurante',
    houseX: 215,
    houseZ: 15,
    yaw: Math.PI / 2,
    dropX: 230,
    dropZ: 15,
    wallColor: 0xea580c,
    preferredMissionTypes: ['restaurante', 'multiplos', 'distante'],
  },
  {
    id: 'cust_lavanderia',
    name: 'Lavanderia Industrial Sul',
    clientName: 'Sérgio Mendes',
    address: 'Av. Logística, 400 · Dist. Industrial',
    district: 'industrial',
    buildingType: 'comercio',
    houseX: 95,
    houseZ: 258,
    yaw: Math.PI,
    dropX: 95,
    dropZ: 246,
    wallColor: 0x3b82f6,
    preferredMissionTypes: ['multiplos', 'emergencia'],
  },

  // Jardim Imperial (Lv 4 - VIP Mansions & Upscale Restaurants)
  {
    id: 'cust_vip_1',
    name: 'Mansão Villa Toscana',
    clientName: 'Dr. Henrique Alencar',
    address: 'Av. dos Ipês, 1200 · Jardim Imperial',
    district: 'jardim',
    buildingType: 'mansao',
    houseX: 95,
    houseZ: -282,
    yaw: 0,
    dropX: 95,
    dropZ: -267,
    wallColor: 0xfef3c7,
    preferredMissionTypes: ['vip', 'urgente'],
  },
  {
    id: 'cust_vip_2',
    name: 'Condomínio Sol Nascente',
    clientName: 'Síndica Patrícia',
    address: 'Av. Paulista Sul, 980 · Jardim Imperial',
    district: 'jardim',
    buildingType: 'mansao',
    houseX: 26,
    houseZ: -210,
    yaw: Math.PI / 2,
    dropX: 42,
    dropZ: -210,
    wallColor: 0xe2e8f0,
    preferredMissionTypes: ['vip', 'multiplos'],
  },
  {
    id: 'cust_vip_bistro',
    name: 'Bistrô Imperial Gourmet',
    clientName: 'Chef Laurent',
    address: 'Rua do Comércio, 850 · Jardim Imperial',
    district: 'jardim',
    buildingType: 'restaurante',
    houseX: 110,
    houseZ: -178,
    yaw: 0,
    dropX: 110,
    dropZ: -167,
    wallColor: 0x1e293b,
    preferredMissionTypes: ['vip', 'restaurante', 'multiplos'],
  },
];

export const SPEED_BUMPS: SpeedBump[] = [
  { x: -105, z: 40, yaw: 0, width: 9.5 },
  { x: -50, z: 85, yaw: Math.PI / 2, width: 10.5 },
  { x: -50, z: -25, yaw: Math.PI / 2, width: 10.5 },
  { x: 0, z: -60, yaw: 0, width: 10.5 },
  { x: -150, z: -15, yaw: Math.PI / 2, width: 9.5 },
  { x: 95, z: 40, yaw: 0, width: 9.5 },
];

/**
 * Ambient filler buildings across all 6 neighborhoods so every street feels like a living Brazilian city.
 */
export const AMBIENT_BUILDINGS: BuildingBlock[] = [
  // Vila Nova houses
  { x: -120, z: 22, width: 11, depth: 10, height: 4.4, yaw: 0, style: 'casa', wallColor: 0xfde68a, roofColor: 0xb45309, hasWaterTank: true },
  { x: -72, z: 22, width: 12, depth: 10, height: 6.8, yaw: 0, style: 'sobrado', wallColor: 0xfdba74, roofColor: 0x9a3412, hasWaterTank: true },
  { x: -24, z: 22, width: 11, depth: 10, height: 4.5, yaw: 0, style: 'casa', wallColor: 0xbae6fd, roofColor: 0xb45309, hasWaterTank: true },
  { x: -172, z: 62, width: 11, depth: 10, height: 4.6, yaw: Math.PI / 2, style: 'casa', wallColor: 0xfecaca, roofColor: 0x9a3412, hasWaterTank: true },
  { x: -172, z: 120, width: 12, depth: 11, height: 6.5, yaw: Math.PI / 2, style: 'sobrado', wallColor: 0xd9f99d, roofColor: 0xb45309, hasWaterTank: true },
  { x: -72, z: 62, width: 11, depth: 10, height: 4.4, yaw: Math.PI / 2, style: 'casa', wallColor: 0xfed7aa, roofColor: 0x9a3412, hasWaterTank: true },
  { x: -24, z: 115, width: 12, depth: 11, height: 6.8, yaw: -Math.PI / 2, style: 'sobrado', wallColor: 0xe2e8f0, roofColor: 0x7c2d12, hasWaterTank: true },
  { x: -95, z: 162, width: 12, depth: 10, height: 4.6, yaw: Math.PI, style: 'casa', wallColor: 0xfef08a, roofColor: 0xb45309, hasWaterTank: true },
  { x: -25, z: 162, width: 13, depth: 11, height: 7.2, yaw: Math.PI, style: 'sobrado', wallColor: 0xcbd5e1, roofColor: 0x7c2d12, hasWaterTank: true },
  { x: 18, z: 92, width: 12, depth: 11, height: 4.8, yaw: -Math.PI / 2, style: 'casa', wallColor: 0xfca5a5, roofColor: 0x9a3412, hasWaterTank: true },

  // Centro Comercial buildings & shops
  { x: -120, z: -80, width: 14, depth: 12, height: 10.5, yaw: 0, style: 'loja', wallColor: 0xf8fafc, roofColor: 0x475569, hasWaterTank: true, signText: 'FARMÁCIA POPULAR' },
  { x: -85, z: -80, width: 14, depth: 12, height: 13.0, yaw: 0, style: 'predio', wallColor: 0xe2e8f0, roofColor: 0x334155, hasWaterTank: true },
  { x: -25, z: -80, width: 13, depth: 12, height: 9.5, yaw: 0, style: 'loja', wallColor: 0xfef3c7, roofColor: 0x475569, hasWaterTank: true, signText: 'CASA DAS FERRAGENS' },
  { x: 25, z: -80, width: 14, depth: 12, height: 14.5, yaw: 0, style: 'predio', wallColor: 0xcbd5e1, roofColor: 0x334155, hasWaterTank: true },
  { x: 72, z: -80, width: 13, depth: 12, height: 9.0, yaw: 0, style: 'loja', wallColor: 0xdbeafe, roofColor: 0x475569, hasWaterTank: true, signText: 'SUPERMERCADO CENTRAL' },
  { x: -120, z: -38, width: 14, depth: 12, height: 11.5, yaw: Math.PI, style: 'predio', wallColor: 0xf1f5f9, roofColor: 0x334155, hasWaterTank: true },
  { x: -80, z: -38, width: 13, depth: 11, height: 8.5, yaw: Math.PI, style: 'loja', wallColor: 0xfde68a, roofColor: 0x475569, hasWaterTank: true, signText: 'LOJA DO POVO' },
  { x: -20, z: -38, width: 14, depth: 12, height: 12.5, yaw: Math.PI, style: 'predio', wallColor: 0xe2e8f0, roofColor: 0x334155, hasWaterTank: true },
  { x: 75, z: -15, width: 14, depth: 12, height: 11.0, yaw: -Math.PI / 2, style: 'predio', wallColor: 0xf8fafc, roofColor: 0x334155, hasWaterTank: true },
  { x: 125, z: -80, width: 14, depth: 12, height: 10.0, yaw: 0, style: 'loja', wallColor: 0xfecdd3, roofColor: 0x475569, hasWaterTank: true, signText: 'AÇOUGUE BOI BOM' },

  // Morro da Esperança terraced brick houses
  { x: -174, z: -82, width: 9.5, depth: 8.5, height: 5.5, yaw: Math.PI / 2, style: 'casa', wallColor: 0xc26d4a, roofColor: 0x7c2d12, hasWaterTank: true },
  { x: -174, z: -155, width: 9.5, depth: 8.5, height: 6.2, yaw: Math.PI / 2, style: 'sobrado', wallColor: 0xf59e0b, roofColor: 0x7c2d12, hasWaterTank: true },
  { x: -174, z: -205, width: 9.5, depth: 8.5, height: 5.2, yaw: Math.PI / 2, style: 'casa', wallColor: 0x38bdf8, roofColor: 0x7c2d12, hasWaterTank: true },
  { x: -222, z: -82, width: 9.5, depth: 8.5, height: 5.8, yaw: -Math.PI / 2, style: 'casa', wallColor: 0xfb7185, roofColor: 0x7c2d12, hasWaterTank: true },
  { x: -222, z: -185, width: 9.5, depth: 8.5, height: 6.5, yaw: -Math.PI / 2, style: 'sobrado', wallColor: 0xc26d4a, roofColor: 0x7c2d12, hasWaterTank: true },
  { x: -222, z: -225, width: 9.5, depth: 8.5, height: 5.0, yaw: -Math.PI / 2, style: 'casa', wallColor: 0xfacc15, roofColor: 0x7c2d12, hasWaterTank: true },
  { x: -260, z: -95, width: 10, depth: 9, height: 5.4, yaw: Math.PI / 2, style: 'casa', wallColor: 0xc26d4a, roofColor: 0x9a3412, hasWaterTank: true },
  { x: -260, z: -145, width: 10, depth: 9, height: 6.2, yaw: Math.PI / 2, style: 'sobrado', wallColor: 0x4ade80, roofColor: 0x9a3412, hasWaterTank: true },
  { x: -260, z: -235, width: 10, depth: 9, height: 5.2, yaw: Math.PI / 2, style: 'casa', wallColor: 0xfdba74, roofColor: 0x9a3412, hasWaterTank: true },

  // Distrito Industrial warehouses
  { x: 95, z: 75, width: 22, depth: 16, height: 8.5, yaw: 0, style: 'galpao', wallColor: 0xe2e8f0, roofColor: 0xea580c, hasWaterTank: false, signText: 'TRANSPORTADORA BRASIL' },
  { x: 185, z: 85, width: 24, depth: 18, height: 9.5, yaw: -Math.PI / 2, style: 'galpao', wallColor: 0xcbd5e1, roofColor: 0x1d4ed8, hasWaterTank: false, signText: 'LOGÍSTICA SUL' },
  { x: 25, z: 195, width: 20, depth: 15, height: 8.0, yaw: Math.PI / 2, style: 'galpao', wallColor: 0xf1f5f9, roofColor: 0xd97706, hasWaterTank: false, signText: 'METALÚRGICA FORTE' },

  // Jardim Imperial mansions
  { x: 20, z: -282, width: 16, depth: 13, height: 7.5, yaw: 0, style: 'mansao', wallColor: 0xf8fafc, roofColor: 0x7c2d12, hasWaterTank: false },
  { x: 185, z: -282, width: 16, depth: 13, height: 7.8, yaw: 0, style: 'mansao', wallColor: 0xfef9c3, roofColor: 0x9a3412, hasWaterTank: false },
  { x: 185, z: -205, width: 15, depth: 13, height: 7.4, yaw: -Math.PI / 2, style: 'mansao', wallColor: 0xf1f5f9, roofColor: 0x7c2d12, hasWaterTank: false },
];
