import { idbGet, idbSet } from './cityCacheDb';
import {
  BARRA_MANSA_COS_LAT,
  BARRA_MANSA_ORIGIN_LAT,
  BARRA_MANSA_ORIGIN_LON,
} from './elevationLoader';
import {
  OsmAreaTuple,
  OsmBuildingTuple,
  OsmCompactDataset,
  OsmPoiTuple,
  OsmRoadTuple,
  OsmTreeTuple,
} from './osmTypes';

const IDB_CACHE_KEY = 'barra_mansa_osm_cache_v4';
const LOCAL_STORAGE_FALLBACK_KEY = 'barra_mansa_osm_meta_v4';
const CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

// Origin anchored at Vista Alegre, Barra Mansa / RJ so spawn sits near (0,0)
export const VISTA_ALEGRE_CENTER_LAT = BARRA_MANSA_ORIGIN_LAT;
export const VISTA_ALEGRE_CENTER_LON = BARRA_MANSA_ORIGIN_LON;

// Expanded ~3.6km x 4.1km bbox covering Vista Alegre + Boa Sorte + Ano Bom + Rio Paraíba do Sul & Pontes + Centro de Barra Mansa
export const BARRA_MANSA_BBOX: [number, number, number, number] = [
  -22.5440, // South (Centro de Barra Mansa & Rio Paraíba do Sul)
  -44.2030, // West (Vista Alegre oeste)
  -22.5070, // North (Vista Alegre norte)
  -44.1680, // East (Centro / Ano Bom)
];
export const VISTA_ALEGRE_BBOX = BARRA_MANSA_BBOX;

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const OVERPASS_WAVE_TIMEOUT_MS = 26000;

export type OsmLoadSource =
  | 'overpass'
  | 'local'
  | 'remote'
  | 'cache'
  | 'embedded'
  | 'fallback_procedural';

let memoryCache: OsmCompactDataset | null = null;
let memorySource: OsmLoadSource | null = null;

export interface LoadOsmResult {
  data: OsmCompactDataset | null;
  source: OsmLoadSource;
  error?: string;
}

interface CachedOsmEnvelope {
  version: 4;
  savedAt: number;
  data: OsmCompactDataset;
}

interface OverpassNodeElement {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

interface OverpassWayElement {
  type: 'way';
  id: number;
  nodes?: number[];
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

type OverpassElement =
  | OverpassNodeElement
  | OverpassWayElement
  | { type: string; id: number; tags?: Record<string, string> };

export function projectLatLon(lat: number, lon: number): [number, number] {
  const x = (lon - BARRA_MANSA_ORIGIN_LON) * 111320 * BARRA_MANSA_COS_LAT;
  const z = -(lat - BARRA_MANSA_ORIGIN_LAT) * 110540;
  return [Number(x.toFixed(2)), Number(z.toFixed(2))];
}

function getWorldBboxBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const [s, w, n, e] = BARRA_MANSA_BBOX;
  const [minX, minZ] = projectLatLon(n, w);
  const [maxX, maxZ] = projectLatLon(s, e);
  return {
    minX: Math.round(minX),
    maxX: Math.round(maxX),
    minZ: Math.round(minZ),
    maxZ: Math.round(maxZ),
  };
}

function estimateRoadWidth(tags: Record<string, string>): { width: number; lanes: number } {
  const parsedWidth = parseFloat(tags.width || '');
  const parsedLanes = parseInt(tags.lanes || '', 10);
  const highway = tags.highway || 'residential';
  const name = (tags.name || '').toLowerCase();

  let width = 6.5;
  if (Number.isFinite(parsedWidth) && parsedWidth >= 3.5 && parsedWidth <= 16.0) {
    width = parsedWidth;
  } else if (highway === 'primary' || highway === 'trunk' || highway === 'motorway' || name.includes('avenida')) {
    width = 12.5;
  } else if (highway === 'secondary') {
    width = 10.0;
  } else if (highway === 'tertiary') {
    width = 9.0;
  } else if (highway === 'service' || highway === 'living_street') {
    width = 4.8;
  } else if (highway === 'footway' || highway === 'path' || highway === 'steps' || highway === 'pedestrian') {
    width = 2.8;
  } else if (highway === 'unclassified' || highway === 'residential') {
    width = 6.5;
  }

  const lanes =
    Number.isFinite(parsedLanes) && parsedLanes >= 1 && parsedLanes <= 4
      ? parsedLanes
      : width >= 11
        ? 2
        : 1;

  return { width, lanes };
}

function parseOverpassResponse(json: unknown): OsmCompactDataset | null {
  if (!json || typeof json !== 'object') return null;
  const elements = (json as { elements?: OverpassElement[] }).elements;
  if (!Array.isArray(elements) || elements.length === 0) return null;

  const roads: OsmRoadTuple[] = [];
  const buildings: OsmBuildingTuple[] = [];
  const areas: OsmAreaTuple[] = [];
  const trees: OsmTreeTuple[] = [];
  const pois: OsmPoiTuple[] = [];

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!el) continue;

    if (el.type === 'node' && 'lat' in el && 'lon' in el) {
      if (el.tags?.natural === 'tree') {
        trees.push(projectLatLon(el.lat, el.lon));
      } else if (el.tags?.name && (el.tags.shop || el.tags.amenity)) {
        const [px, pz] = projectLatLon(el.lat, el.lon);
        const cat = el.tags.shop || el.tags.amenity || 'comercio';
        pois.push([el.tags.name.trim(), cat, px, pz]);
      }
      continue;
    }

    if (el.type !== 'way' || !('geometry' in el) || !Array.isArray(el.geometry) || el.geometry.length < 2) {
      continue;
    }

    const tags = el.tags || {};
    const pts: [number, number][] = el.geometry.map((g) => projectLatLon(g.lat, g.lon));

    if (tags.highway) {
      const hw = tags.highway;
      const isVehicleRoad = [
        'motorway',
        'trunk',
        'primary',
        'secondary',
        'tertiary',
        'unclassified',
        'residential',
        'living_street',
        'service',
        'motorway_link',
        'trunk_link',
        'primary_link',
        'secondary_link',
        'tertiary_link',
      ].includes(hw);
      if (isVehicleRoad) {
        const { width, lanes } = estimateRoadWidth(tags);
        const isBridge =
          Boolean(tags.bridge && tags.bridge !== 'no' && tags.bridge !== 'false') ||
          (tags.name || '').toLowerCase().includes('ponte') ||
          (tags.name || '').toLowerCase().includes('viaduto');
        roads.push([tags.name || '', hw, width, lanes, pts, isBridge]);
      }
      continue;
    }

    if (tags.building && pts.length >= 3) {
      const cleanPts =
        pts.length > 3 &&
        Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.2
          ? pts.slice(0, -1)
          : pts;
      if (cleanPts.length < 3) continue;

      const parsedH = parseFloat(tags.height || '');
      const parsedL = parseInt(tags['building:levels'] || '', 10);
      const height = Number.isFinite(parsedH) && parsedH >= 2.6 && parsedH <= 36 ? parsedH : 0;
      const levels = Number.isFinite(parsedL) && parsedL >= 1 && parsedL <= 12 ? parsedL : 0;
      const addrStreet = tags['addr:street']?.trim() || undefined;
      const addrHouseNumber = tags['addr:housenumber']?.trim() || undefined;
      buildings.push([height, levels, cleanPts, addrStreet, addrHouseNumber]);

      if (tags.name && (tags.shop || tags.amenity)) {
        let cx = 0;
        let cz = 0;
        for (let p = 0; p < cleanPts.length; p++) {
          cx += cleanPts[p][0];
          cz += cleanPts[p][1];
        }
        pois.push([
          tags.name.trim(),
          tags.shop || tags.amenity || 'comercio',
          Number((cx / cleanPts.length).toFixed(1)),
          Number((cz / cleanPts.length).toFixed(1)),
        ]);
      }
      continue;
    }

    if (
      tags.waterway === 'river' ||
      tags.waterway === 'riverbank' ||
      tags.waterway === 'stream' ||
      tags.waterway === 'canal' ||
      tags.natural === 'water'
    ) {
      const lowerName = (tags.name || '').toLowerCase();
      const isClosed =
        pts.length >= 4 &&
        Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 3.0;
      if (isClosed && (tags.natural === 'water' || tags.waterway === 'riverbank')) {
        areas.push(['water', tags.name || 'Rio Paraíba do Sul', pts.slice(0, -1), 0]);
      } else {
        const defaultW =
          tags.waterway === 'river'
            ? lowerName.includes('paraíba') || lowerName.includes('paraiba')
              ? 64
              : 24
            : tags.waterway === 'canal'
              ? 14
              : 10;
        const parsedW = parseFloat(tags.width || '');
        const riverW = Number.isFinite(parsedW) && parsedW >= 4 && parsedW <= 120 ? parsedW : defaultW;
        areas.push(['river', tags.name || 'Rio', pts, riverW]);
      }
      continue;
    }

    if (
      tags.leisure === 'park' ||
      tags.leisure === 'pitch' ||
      tags.leisure === 'playground' ||
      tags.landuse === 'grass' ||
      tags.landuse === 'recreation_ground' ||
      tags.natural === 'wood' ||
      tags.natural === 'scrub'
    ) {
      const kind =
        tags.natural === 'wood' ? 'wood' : tags.natural === 'scrub' ? 'scrub' : 'park';
      if (pts.length >= 3) {
        areas.push([kind, tags.name || '', pts]);
      }
    }
  }

  return {
    meta: {
      center: [BARRA_MANSA_ORIGIN_LAT, BARRA_MANSA_ORIGIN_LON],
      bbox: BARRA_MANSA_BBOX,
      area: 'Barra Mansa & Vista Alegre, RJ',
      attribution: '© OpenStreetMap contributors · ODbL',
      source: 'Overpass API',
      date: new Date().toISOString().slice(0, 10),
      bounds: getWorldBboxBounds(),
    },
    roads,
    buildings,
    areas,
    trees,
    pois,
  };
}

export function isValidOsmDataset(obj: unknown): obj is OsmCompactDataset {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as OsmCompactDataset;
  if (
    !candidate.meta ||
    !Array.isArray(candidate.roads) ||
    !Array.isArray(candidate.buildings)
  ) {
    return false;
  }
  const namedRoadsCount = candidate.roads.filter((r) => Boolean(r[0] && r[0].trim().length > 1)).length;
  return candidate.roads.length >= 40 && namedRoadsCount >= 12 && candidate.buildings.length >= 80;
}

function buildOverpassQuery(): string {
  const [s, w, n, e] = BARRA_MANSA_BBOX;
  const bbox = `${s},${w},${n},${e}`;
  return `
[out:json][timeout:24];
(
  way["highway"](${bbox});
  way["building"](${bbox});
  way["waterway"~"river|riverbank|stream|canal"](${bbox});
  way["natural"="water"](${bbox});
  way["leisure"~"park|pitch|playground"](${bbox});
  way["landuse"~"grass|recreation_ground"](${bbox});
  way["natural"~"wood|scrub"](${bbox});
  node["natural"="tree"](${bbox});
  node["name"]["shop"](${bbox});
  node["name"]["amenity"~"restaurant|bakery|cafe|pharmacy|fuel|supermarket|car_repair"](${bbox});
);
out tags geom;
`.trim();
}

async function fetchFromOverpassSingle(
  endpoint: string,
  query: string,
  timeoutMs: number,
  sharedAbort: AbortController,
): Promise<OsmCompactDataset> {
  const localController = new AbortController();
  const onParentAbort = () => localController.abort();
  sharedAbort.signal.addEventListener('abort', onParentAbort, { once: true });
  const timer = window.setTimeout(() => localController.abort(), timeoutMs);

  try {
    const body = `data=${encodeURIComponent(query)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
      body,
      signal: localController.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${endpoint}`);
    }
    const json = await res.json();
    const parsed = parseOverpassResponse(json);
    if (!parsed || !isValidOsmDataset(parsed)) {
      throw new Error(`Invalid OSM payload from ${endpoint}`);
    }
    return parsed;
  } finally {
    window.clearTimeout(timer);
    sharedAbort.signal.removeEventListener('abort', onParentAbort);
  }
}

function raceOverpassEndpoints(query: string, timeoutMs: number): Promise<OsmCompactDataset | null> {
  const sharedAbort = new AbortController();
  return new Promise((resolve) => {
    let remaining = OVERPASS_ENDPOINTS.length;
    let settled = false;

    const done = (result: OsmCompactDataset | null) => {
      if (settled) return;
      settled = true;
      sharedAbort.abort();
      resolve(result);
    };

    for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
      fetchFromOverpassSingle(OVERPASS_ENDPOINTS[i], query, timeoutMs, sharedAbort)
        .then((dataset) => {
          if (dataset) done(dataset);
          else {
            remaining--;
            if (remaining <= 0) done(null);
          }
        })
        .catch(() => {
          remaining--;
          if (remaining <= 0) done(null);
        });
    }
  });
}

/**
 * Synchronous memory-only check (IndexedDB reads are async).
 */
export function loadVistaAlegreOsmSync(): LoadOsmResult {
  if (memoryCache) {
    return { data: memoryCache, source: memorySource || 'cache' };
  }
  return { data: null, source: 'fallback_procedural', error: 'Cache OSM em memória vazio.' };
}

/**
 * Async loader with IndexedDB versioned cache + Overpass mirror race + retry.
 * Cleanly falls back to procedural city if network fails.
 */
export async function loadVistaAlegreOsmData(
  onProgress?: (pct: number, label: string) => void,
): Promise<LoadOsmResult> {
  if (memoryCache) {
    onProgress?.(44, 'Mapa OSM em memória pronto');
    return { data: memoryCache, source: memorySource || 'cache' };
  }

  onProgress?.(10, 'Verificando cache local de Barra Mansa…');
  const cachedEnvelope = await idbGet<CachedOsmEnvelope>(IDB_CACHE_KEY);
  if (
    cachedEnvelope &&
    cachedEnvelope.version === 4 &&
    Date.now() - cachedEnvelope.savedAt < CACHE_MAX_AGE_MS &&
    isValidOsmDataset(cachedEnvelope.data)
  ) {
    memoryCache = cachedEnvelope.data;
    memorySource = 'cache';
    onProgress?.(44, 'Mapa de Barra Mansa carregado do cache');
    return { data: cachedEnvelope.data, source: 'cache' };
  }

  // Fallback check if small dataset happened to fit in localStorage
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const lsRaw = localStorage.getItem(LOCAL_STORAGE_FALLBACK_KEY);
      if (lsRaw) {
        const parsed = JSON.parse(lsRaw) as CachedOsmEnvelope;
        if (
          parsed?.version === 4 &&
          Date.now() - parsed.savedAt < CACHE_MAX_AGE_MS &&
          isValidOsmDataset(parsed.data)
        ) {
          memoryCache = parsed.data;
          memorySource = 'cache';
          onProgress?.(44, 'Mapa carregado do cache');
          return { data: parsed.data, source: 'cache' };
        }
      }
    } catch {
      // ignore
    }
  }

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return { data: null, source: 'fallback_procedural', error: 'Ambiente sem fetch.' };
  }

  const query = buildOverpassQuery();
  for (let attempt = 0; attempt < 2; attempt++) {
    onProgress?.(
      attempt === 0 ? 18 : 30,
      attempt === 0
        ? 'Baixando Barra Mansa e Vista Alegre (OSM)…'
        : 'Tentando servidor espelho OpenStreetMap…',
    );
    const dataset = await raceOverpassEndpoints(query, OVERPASS_WAVE_TIMEOUT_MS);
    if (dataset) {
      memoryCache = dataset;
      memorySource = 'overpass';
      onProgress?.(44, 'Salvando mapa em cache local…');
      const envelope: CachedOsmEnvelope = {
        version: 4,
        savedAt: Date.now(),
        data: dataset,
      };
      void idbSet(IDB_CACHE_KEY, envelope);
      return { data: dataset, source: 'overpass' };
    }
    if (attempt === 0) {
      await new Promise((r) => window.setTimeout(r, 850));
    }
  }

  return {
    data: null,
    source: 'fallback_procedural',
    error: 'Overpass API indisponível após retry — fallback procedural ativo.',
  };
}

export function getCachedOsmData(): OsmCompactDataset | null {
  return memoryCache;
}
