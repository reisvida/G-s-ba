import {
  OsmAreaTuple,
  OsmBuildingTuple,
  OsmCompactDataset,
  OsmRoadTuple,
  OsmTreeTuple,
} from './osmTypes';

const LOCAL_STORAGE_KEY = 'vista_alegre_osm_cache_v3';
const CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

// Vista Alegre, Barra Mansa / RJ
export const VISTA_ALEGRE_CENTER_LAT = -22.5102986;
export const VISTA_ALEGRE_CENTER_LON = -44.1957236;
export const VISTA_ALEGRE_BBOX: [number, number, number, number] = [
  -22.5148, -44.2007, -22.5058, -44.1907,
];

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const OVERPASS_WAVE_TIMEOUT_MS = 20000;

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
  version: 3;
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

function projectLatLon(lat: number, lon: number): [number, number] {
  const cosLat = Math.cos((VISTA_ALEGRE_CENTER_LAT * Math.PI) / 180);
  const x = (lon - VISTA_ALEGRE_CENTER_LON) * 111320 * cosLat;
  const z = -(lat - VISTA_ALEGRE_CENTER_LAT) * 110540;
  return [Number(x.toFixed(2)), Number(z.toFixed(2))];
}

function estimateRoadWidth(tags: Record<string, string>): { width: number; lanes: number } {
  const parsedWidth = parseFloat(tags.width || '');
  const parsedLanes = parseInt(tags.lanes || '', 10);
  const highway = tags.highway || 'residential';
  const name = (tags.name || '').toLowerCase();

  let width = 6.5; // realistic Brazilian residential street (6-7m)
  if (Number.isFinite(parsedWidth) && parsedWidth >= 3.5 && parsedWidth <= 15.0) {
    width = parsedWidth;
  } else if (highway === 'primary' || highway === 'trunk' || name.includes('avenida')) {
    width = 12.5; // avenue (12-14m)
  } else if (highway === 'secondary') {
    width = 10.0; // collector/secondary (8-10m)
  } else if (highway === 'tertiary') {
    width = 9.0; // collector (8-10m)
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

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!el) continue;

    if (el.type === 'node' && 'lat' in el && 'lon' in el) {
      if (el.tags?.natural === 'tree') {
        trees.push(projectLatLon(el.lat, el.lon));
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
        'primary_link',
        'secondary_link',
        'tertiary_link',
      ].includes(hw);
      if (isVehicleRoad) {
        const { width, lanes } = estimateRoadWidth(tags);
        roads.push([tags.name || '', hw, width, lanes, pts]);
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
      const height = Number.isFinite(parsedH) && parsedH >= 2.6 && parsedH <= 21 ? parsedH : 0;
      const levels = Number.isFinite(parsedL) && parsedL >= 1 && parsedL <= 7 ? parsedL : 0;
      const addrStreet = tags['addr:street']?.trim() || undefined;
      const addrHouseNumber = tags['addr:housenumber']?.trim() || undefined;
      buildings.push([height, levels, cleanPts, addrStreet, addrHouseNumber]);
      continue;
    }

    if (tags.waterway === 'river' || tags.waterway === 'stream' || tags.natural === 'water') {
      areas.push(['river', tags.name || 'Rio', pts]);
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
      center: [VISTA_ALEGRE_CENTER_LAT, VISTA_ALEGRE_CENTER_LON],
      bbox: VISTA_ALEGRE_BBOX,
      area: 'Vista Alegre, Barra Mansa - RJ',
      attribution: '© OpenStreetMap contributors · ODbL',
      source: 'Overpass API',
      date: new Date().toISOString().slice(0, 10),
    },
    roads,
    buildings,
    areas,
    trees,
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
  return candidate.roads.length >= 18 && namedRoadsCount >= 5 && candidate.buildings.length >= 40;
}

function readFromLocalStorage(): OsmCompactDataset | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedOsmEnvelope | OsmCompactDataset;
    if (
      parsed &&
      typeof parsed === 'object' &&
      'version' in parsed &&
      parsed.version === 3 &&
      'data' in parsed
    ) {
      if (Date.now() - parsed.savedAt > CACHE_MAX_AGE_MS) {
        return null;
      }
      return isValidOsmDataset(parsed.data) ? parsed.data : null;
    }
    return isValidOsmDataset(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function saveToLocalStorage(data: OsmCompactDataset): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const envelope: CachedOsmEnvelope = {
      version: 3,
      savedAt: Date.now(),
      data,
    };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota exceeded errors
  }
}

function buildOverpassQuery(): string {
  const [s, w, n, e] = VISTA_ALEGRE_BBOX;
  const bbox = `${s},${w},${n},${e}`;
  return `
[out:json][timeout:18];
(
  way["highway"](${bbox});
  way["building"](${bbox});
  way["waterway"~"river|stream"](${bbox});
  way["natural"="water"](${bbox});
  way["leisure"~"park|pitch|playground"](${bbox});
  way["landuse"~"grass|recreation_ground"](${bbox});
  way["natural"~"wood|scrub"](${bbox});
  node["natural"="tree"](${bbox});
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
 * Synchronous cache-only check (no embedded JSON, never throws or blocks).
 */
export function loadVistaAlegreOsmSync(): LoadOsmResult {
  if (memoryCache) {
    return { data: memoryCache, source: memorySource || 'cache' };
  }

  const cached = readFromLocalStorage();
  if (cached) {
    memoryCache = cached;
    memorySource = 'cache';
    return { data: cached, source: 'cache' };
  }

  return { data: null, source: 'fallback_procedural', error: 'Cache OSM vazio — aguardando fetch Overpass.' };
}

/**
 * Async loader with NO embedded dataset:
 * memory cache -> versioned localStorage cache -> parallel race of Overpass mirrors (~20s) + 1 auto-retry.
 */
export async function loadVistaAlegreOsmData(): Promise<LoadOsmResult> {
  if (memoryCache) {
    return { data: memoryCache, source: memorySource || 'cache' };
  }

  const cached = readFromLocalStorage();
  if (cached) {
    memoryCache = cached;
    memorySource = 'cache';
    return { data: cached, source: 'cache' };
  }

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return { data: null, source: 'fallback_procedural', error: 'Ambiente sem fetch.' };
  }

  const query = buildOverpassQuery();
  for (let attempt = 0; attempt < 2; attempt++) {
    const dataset = await raceOverpassEndpoints(query, OVERPASS_WAVE_TIMEOUT_MS);
    if (dataset) {
      memoryCache = dataset;
      memorySource = 'overpass';
      saveToLocalStorage(dataset);
      return { data: dataset, source: 'overpass' };
    }
    if (attempt === 0) {
      await new Promise((r) => window.setTimeout(r, 900));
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
