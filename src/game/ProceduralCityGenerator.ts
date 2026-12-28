import { DistrictId } from '../types/game';
import {
  AMBIENT_BUILDINGS,
  BuildingBlock,
  CITY_LANDMARKS,
  CITY_PARK_RECT,
  CUSTOMER_HOUSES,
  getDistrictAt,
  ROAD_SEGMENTS,
  WORLD_POIS,
} from './WorldLayout';

/**
 * 1. GERAÇÃO PROCEDURAL
 * Seeded deterministic PRNG (Mulberry32) so city layouts are rich,
 * completely varied (no repeated buildings), and stable across reloads.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ProceduralBuildingArchetype =
  | 'torre_vidro'
  | 'predio_escalonado'
  | 'predio_comercial'
  | 'loja_esquina'
  | 'casa_l'
  | 'casa_gabled'
  | 'sobrado_varanda'
  | 'galpao_serra'
  | 'mansao_moderna';

export interface ProceduralBuildingSpec {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  yaw: number;
  district: DistrictId;
  archetype: ProceduralBuildingArchetype;
  wallColor: number;
  accentColor: number;
  roofColor: number;
  useBrick: boolean;
  useConcrete: boolean;
  useGlassCurtain: boolean;
  hasWaterTank: boolean;
  hasBalconies: boolean;
  hasAwning: boolean;
  hasRooftopUnits: boolean;
  hasSetback: boolean;
  setbackRatio: number;
  windowAtlasIndex: number; // 0..3 varied emissive facade patterns
  emissiveTint: number;
  emissiveMult: number;
  signText?: string;
  signBg?: string;
  signFg?: string;
  seed: number;
}

/**
 * River channel geometry helper ("Rio da Cidade") — runs cleanly along the
 * southern and eastern waterfront perimeter without blocking any playable road
 * or customer house. Rodovia BR-116 crosses cleanly on a concrete bridge.
 */
export const RIVER_BOUNDS = {
  southMinX: -340,
  southMaxX: 342,
  southMinZ: 270,
  southMaxZ: 326,
  eastMinX: 278,
  eastMaxX: 342,
  eastMinZ: -350,
  eastMaxZ: 326,
} as const;

export function isInRiverChannel(x: number, z: number, pad = 0): boolean {
  const inSouth =
    x >= RIVER_BOUNDS.southMinX - pad &&
    x <= RIVER_BOUNDS.southMaxX + pad &&
    z >= RIVER_BOUNDS.southMinZ - pad &&
    z <= RIVER_BOUNDS.southMaxZ + pad;
  const inEast =
    x >= RIVER_BOUNDS.eastMinX - pad &&
    x <= RIVER_BOUNDS.eastMaxX + pad &&
    z >= RIVER_BOUNDS.eastMinZ - pad &&
    z <= RIVER_BOUNDS.eastMaxZ + pad;
  return inSouth || inEast;
}

const COMMERCIAL_SIGNS: { text: string; bg: string; fg: string }[] = [
  { text: 'PADARIA CENTRAL', bg: '#7c2d12', fg: '#fde047' },
  { text: 'CAFÉ PAULISTA', bg: '#1e1b4b', fg: '#fbbf24' },
  { text: 'MERCADO SOL', bg: '#064e3b', fg: '#fef08a' },
  { text: 'AUTO PEÇAS BR', bg: '#0f172a', fg: '#38bdf8' },
  { text: 'ÓTICA VISÃO', bg: '#4c1d95', fg: '#f8fafc' },
  { text: 'PIZZARIA NAPOLI', bg: '#7f1d1d', fg: '#fde68a' },
  { text: 'FARMÁCIA 24H', bg: '#0c4a6e', fg: '#e0f2fe' },
  { text: 'LIVRARIA CIDADE', bg: '#3f3f46', fg: '#fcd34d' },
  { text: 'BARBEARIA REIS', bg: '#18181b', fg: '#f59e0b' },
  { text: 'MODA URBANA', bg: '#831843', fg: '#fce7f3' },
  { text: 'ELETRÔNICOS MAX', bg: '#172554', fg: '#7dd3fc' },
  { text: 'CHURRASCARIA VIP', bg: '#450a0a', fg: '#fbbf24' },
];

const DISTRICT_WALL_PALETTES: Record<DistrictId, number[]> = {
  centro: [0xd6d3d1, 0xcbd5e1, 0xe2e8f0, 0x94a3b8, 0xbec5ce, 0xe5e0d5, 0xa8b2bf, 0xc7c2b8],
  vila_nova: [0xf2d0a4, 0xe6b89c, 0xc9d7df, 0xd8e2c8, 0xf3e5ab, 0xd6c7b8, 0xb8cdd4, 0xe8c3b9],
  morro: [0xc26d4a, 0xd98254, 0xb55d42, 0xe0a96d, 0x7aa5c4, 0xd97d84, 0xe3b85b, 0x8cb38e],
  industrial: [0x94a3b8, 0xa1a1aa, 0xb0bac5, 0x8b95a5, 0xc2c8d0, 0x7e8a98],
  jardim: [0xf5f2eb, 0xe8e4da, 0xd9d4c7, 0xcbd5d0, 0xede6d6, 0xdedbd2],
  rodovia: [0xc8cdd4, 0xd6d1c4, 0xb4bcc8, 0xdfd8c8, 0xa8b1bc],
};

const ROOF_PALETTES: Record<DistrictId, number[]> = {
  centro: [0x334155, 0x475569, 0x3f3f46, 0x27272a],
  vila_nova: [0x9a3412, 0xb45309, 0x7c2d12, 0x854d0e],
  morro: [0x7c2d12, 0x9a3412, 0x6b3a24, 0x57534e],
  industrial: [0x475569, 0x334155, 0x1e3a8a, 0x7c2d12, 0x9a3412],
  jardim: [0x3f3f46, 0x52525b, 0x6b4423, 0x334155],
  rodovia: [0x475569, 0x7c2d12, 0x334155],
};

const ACCENT_PALETTES = [0x0ea5e9, 0xf59e0b, 0xdc2626, 0x10b981, 0x334155, 0xe2e8f0, 0x6366f1];
const EMISSIVE_TINTS = [0xffcf7d, 0xffb85c, 0xffe4b5, 0xcbe8ff];

function distToSegment(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
}

interface LotRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function rectsOverlap(a: LotRect, b: LotRect, pad = 2.6): boolean {
  return (
    a.minX - pad < b.maxX &&
    a.maxX + pad > b.minX &&
    a.minZ - pad < b.maxZ &&
    a.maxZ + pad > b.minZ
  );
}

/**
 * Generates an entire seeded, non-repeating procedural city around existing
 * roads, customer houses, POIs, and base ambient blocks.
 */
export function generateProceduralDistricts(seed = 20261228): ProceduralBuildingSpec[] {
  const rng = createSeededRng(seed);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
  const range = (min: number, max: number) => min + rng() * (max - min);

  const occupied: LotRect[] = [];

  // Register existing customer houses (generous margin so gates/dropoffs stay open)
  CUSTOMER_HOUSES.forEach((ch) => {
    const r = ch.buildingType === 'mansao' ? 12.5 : 10.5;
    occupied.push({
      minX: ch.houseX - r,
      maxX: ch.houseX + r,
      minZ: ch.houseZ - r,
      maxZ: ch.houseZ + r,
    });
    occupied.push({
      minX: ch.dropX - 7,
      maxX: ch.dropX + 7,
      minZ: ch.dropZ - 7,
      maxZ: ch.dropZ + 7,
    });
  });

  // Register existing ambient buildings so nothing clips
  AMBIENT_BUILDINGS.forEach((b: BuildingBlock) => {
    const rot90 = Math.abs(Math.sin(b.yaw)) > 0.7;
    const hx = (rot90 ? b.depth : b.width) * 0.54;
    const hz = (rot90 ? b.width : b.depth) * 0.54;
    occupied.push({
      minX: b.x - hx,
      maxX: b.x + hx,
      minZ: b.z - hz,
      maxZ: b.z + hz,
    });
  });

  // Register POIs (Depot, Gas Stations, Workshops, Wholesale)
  WORLD_POIS.forEach((p) => {
    const r = p.radius + 9;
    occupied.push({
      minX: p.x - r,
      maxX: p.x + r,
      minZ: p.z - r,
      maxZ: p.z + r,
    });
  });

  // Register Praça da Matriz & major civic landmarks so procedural buildings keep them clear
  occupied.push({
    minX: CITY_PARK_RECT.x - CITY_PARK_RECT.w * 0.5 - 6,
    maxX: CITY_PARK_RECT.x + CITY_PARK_RECT.w * 0.5 + 6,
    minZ: CITY_PARK_RECT.z - CITY_PARK_RECT.d * 0.5 - 6,
    maxZ: CITY_PARK_RECT.z + CITY_PARK_RECT.d * 0.5 + 6,
  });
  CITY_LANDMARKS.forEach((lm) => {
    const r = lm.radius ? lm.radius + 6 : 6;
    occupied.push({
      minX: lm.x - r,
      maxX: lm.x + r,
      minZ: lm.z - r,
      maxZ: lm.z + r,
    });
  });

  const result: ProceduralBuildingSpec[] = [];

  // Keep Depósito São Jorge garage bay open for starter utility pickup
  occupied.push({
    minX: -116,
    maxX: -94,
    minZ: 44,
    maxZ: 62,
  });

  // Candidate urban grid parcels across all districts + scenic waterfront skyline
  const candidateZones: {
    xMin: number;
    xMax: number;
    zMin: number;
    zMax: number;
    stepX: number;
    stepZ: number;
    density: number;
    skylineBonus?: boolean;
  }[] = [
    // Inner dense city blocks (Centro, Vila Nova, Industrial, Jardim, Morro)
    { xMin: -288, xMax: 215, zMin: -292, zMax: 222, stepX: 22, stepZ: 22, density: 0.90 },
    // Scenic Far-East Skyline across the river (reflects gorgeously on the water!)
    { xMin: 356, xMax: 392, zMin: -280, zMax: 280, stepX: 28, stepZ: 28, density: 0.80, skylineBonus: true },
    // Scenic Far-South Waterfront skyline across the river
    { xMin: -280, xMax: 340, zMin: 344, zMax: 378, stepX: 30, stepZ: 28, density: 0.72, skylineBonus: true },
  ];

  let count = 0;

  for (const zone of candidateZones) {
    for (let gx = zone.xMin; gx <= zone.xMax; gx += zone.stepX) {
      for (let gz = zone.zMin; gz <= zone.zMax; gz += zone.stepZ) {
        if (rng() > zone.density) continue;

        const jitterX = range(-4.5, 4.5);
        const jitterZ = range(-4.5, 4.5);
        const x = gx + jitterX;
        const z = gz + jitterZ;

        // Avoid river channel (with promenade buffer)
        if (isInRiverChannel(x, z, 11.5)) continue;

        // Determine district & archetype
        const district: DistrictId = zone.skylineBonus ? 'centro' : getDistrictAt(x, z);

        let archetype: ProceduralBuildingArchetype;
        let width: number;
        let depth: number;
        let height: number;
        let useBrick = false;
        let useConcrete = false;
        let useGlassCurtain = false;
        let hasBalconies = false;
        let hasAwning = false;
        let hasSetback = false;
        let hasWaterTank = false;
        let hasRooftopUnits = false;
        let signText: string | undefined;
        let signBg: string | undefined;
        let signFg: string | undefined;

        const roll = rng();

        if (zone.skylineBonus) {
          // Dramatic reflective skyscrapers backing the river horizon
          if (roll < 0.62) {
            archetype = 'torre_vidro';
            width = range(15, 23);
            depth = range(15, 22);
            height = range(30, 68);
            useGlassCurtain = true;
            hasSetback = rng() > 0.3;
            hasRooftopUnits = true;
          } else {
            archetype = 'predio_escalonado';
            width = range(14, 21);
            depth = range(14, 20);
            height = range(22, 46);
            useConcrete = true;
            hasBalconies = rng() > 0.4;
            hasSetback = true;
            hasRooftopUnits = true;
          }
        } else if (district === 'centro') {
          if (roll < 0.42) {
            archetype = 'torre_vidro';
            width = range(13, 19);
            depth = range(13, 18);
            height = range(30, 68);
            useGlassCurtain = true;
            hasSetback = rng() > 0.3;
            hasRooftopUnits = true;
          } else if (roll < 0.74) {
            archetype = 'predio_escalonado';
            width = range(12, 16.5);
            depth = range(11, 15.5);
            height = range(18, 42);
            useConcrete = rng() > 0.3;
            useBrick = !useConcrete && rng() > 0.65;
            hasBalconies = rng() > 0.25;
            hasSetback = rng() > 0.4;
            hasRooftopUnits = true;
            hasWaterTank = rng() > 0.55;
          } else {
            archetype = 'loja_esquina';
            width = range(11, 14.5);
            depth = range(10, 13.5);
            height = range(7.5, 12.5);
            useConcrete = rng() > 0.4;
            hasAwning = true;
            hasWaterTank = rng() > 0.5;
            const sign = pick(COMMERCIAL_SIGNS);
            signText = sign.text;
            signBg = sign.bg;
            signFg = sign.fg;
          }
        } else if (district === 'industrial') {
          archetype = 'galpao_serra';
          width = range(15, 22);
          depth = range(12, 17);
          height = range(7.5, 12.5);
          useConcrete = rng() > 0.45;
          hasRooftopUnits = true;
          if (rng() > 0.55) {
            const sign = pick(COMMERCIAL_SIGNS);
            signText = sign.text;
            signBg = sign.bg;
            signFg = sign.fg;
          }
        } else if (district === 'jardim') {
          archetype = 'mansao_moderna';
          width = range(13, 17.5);
          depth = range(11, 14.5);
          height = range(6.8, 10.2);
          useConcrete = rng() > 0.5;
          hasBalconies = rng() > 0.35;
          hasRooftopUnits = rng() > 0.6;
        } else if (district === 'morro') {
          if (roll < 0.55) {
            archetype = 'casa_gabled';
            width = range(7.8, 10.5);
            depth = range(7.5, 10.0);
            height = range(4.0, 6.2);
            useBrick = rng() > 0.38;
            hasWaterTank = rng() > 0.28;
          } else {
            archetype = 'sobrado_varanda';
            width = range(8.2, 10.8);
            depth = range(7.8, 10.2);
            height = range(6.0, 8.6);
            useBrick = rng() > 0.45;
            hasBalconies = rng() > 0.35;
            hasWaterTank = rng() > 0.3;
          }
        } else if (district === 'rodovia') {
          if (roll < 0.5) {
            archetype = 'galpao_serra';
            width = range(14, 19);
            depth = range(11, 15);
            height = range(7, 11.5);
            useConcrete = true;
            hasRooftopUnits = true;
          } else {
            archetype = 'loja_esquina';
            width = range(11, 14);
            depth = range(10, 12.5);
            height = range(5.5, 9.5);
            useConcrete = rng() > 0.5;
            hasAwning = true;
            const sign = pick(COMMERCIAL_SIGNS);
            signText = sign.text;
            signBg = sign.bg;
            signFg = sign.fg;
          }
        } else {
          // vila_nova
          if (roll < 0.4) {
            archetype = 'casa_l';
            width = range(9.5, 12.2);
            depth = range(8.5, 11.2);
            height = range(4.0, 5.2);
            useBrick = rng() > 0.7;
            hasWaterTank = rng() > 0.3;
          } else if (roll < 0.72) {
            archetype = 'sobrado_varanda';
            width = range(9.5, 12.5);
            depth = range(8.8, 11.5);
            height = range(6.2, 8.2);
            useConcrete = rng() > 0.65;
            hasBalconies = true;
            hasWaterTank = rng() > 0.35;
          } else if (roll < 0.9) {
            archetype = 'predio_comercial';
            width = range(11, 14.5);
            depth = range(10, 13);
            height = range(9.5, 15.5);
            useConcrete = true;
            hasAwning = true;
            hasBalconies = rng() > 0.4;
            hasRooftopUnits = true;
          } else {
            archetype = 'casa_gabled';
            width = range(8.8, 11.5);
            depth = range(8.2, 10.8);
            height = range(4.2, 5.5);
            useBrick = rng() > 0.6;
            hasWaterTank = rng() > 0.4;
          }
        }

        // Orient building toward the nearest road segment
        let nearestDist = Infinity;
        let yaw = 0;
        let tooCloseToRoad = false;
        const approxRadius = Math.max(width, depth) * 0.52;

        for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
          const s = ROAD_SEGMENTS[i];
          const d = distToSegment(x, z, s.x1, s.z1, s.x2, s.z2);
          const minAllowed = s.width * 0.5 + (s.hasSidewalk ? 2.6 : 1.5) + approxRadius;
          if (d < minAllowed) {
            tooCloseToRoad = true;
            break;
          }
          if (d < nearestDist) {
            nearestDist = d;
            const dx = s.x2 - s.x1;
            const dz = s.z2 - s.z1;
            const len = Math.hypot(dx, dz) || 1;
            const t = Math.max(
              0,
              Math.min(1, ((x - s.x1) * dx + (z - s.z1) * dz) / (len * len)),
            );
            const projX = s.x1 + dx * t;
            const projZ = s.z1 + dz * t;
            const rawAngle = Math.atan2(projX - x, projZ - z);
            // Snap cleanly to street-aligned cardinal orientation
            yaw = Math.round(rawAngle / (Math.PI / 2)) * (Math.PI / 2);
          }
        }
        if (tooCloseToRoad) continue;

        const rot90 = Math.abs(Math.sin(yaw)) > 0.7;
        const hx = (rot90 ? depth : width) * 0.5;
        const hz = (rot90 ? width : depth) * 0.5;
        const rect: LotRect = {
          minX: x - hx,
          maxX: x + hx,
          minZ: z - hz,
          maxZ: z + hz,
        };

        // Ensure zero overlap with existing buildings/customer houses/POIs/procedural blocks
        let collides = false;
        for (let i = 0; i < occupied.length; i++) {
          if (rectsOverlap(rect, occupied[i], zone.skylineBonus ? 3.0 : 2.2)) {
            collides = true;
            break;
          }
        }
        if (collides) continue;

        occupied.push(rect);

        const wallColor = pick(DISTRICT_WALL_PALETTES[district]);
        const roofColor = pick(ROOF_PALETTES[district]);
        const accentColor = pick(ACCENT_PALETTES);

        result.push({
          id: `proc_${count++}`,
          x,
          z,
          width,
          depth,
          height,
          yaw,
          district,
          archetype,
          wallColor,
          accentColor,
          roofColor,
          useBrick,
          useConcrete,
          useGlassCurtain,
          hasWaterTank,
          hasBalconies,
          hasAwning,
          hasRooftopUnits,
          hasSetback,
          setbackRatio: range(0.58, 0.78),
          windowAtlasIndex: Math.floor(rng() * 4),
          emissiveTint: pick(EMISSIVE_TINTS),
          emissiveMult: range(0.55, 1.45),
          signText,
          signBg,
          signFg,
          seed: Math.floor(rng() * 100000),
        });
      }
    }
  }

  return result;
}
