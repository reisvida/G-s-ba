import { OsmCompactDataset } from './osmTypes';
import embeddedOsmJson from './vista-alegre-osm.json';

const LOCAL_STORAGE_KEY = 'vista_alegre_osm_cache_v1';
const REMOTE_URL = 'https://gas-delivery-simulator.web.app/data/vista-alegre-osm.json';
const LOCAL_URL = '/data/vista-alegre-osm.json';

export type OsmLoadSource = 'local' | 'remote' | 'cache' | 'embedded' | 'fallback_procedural';

let memoryCache: OsmCompactDataset | null = null;
let memorySource: OsmLoadSource | null = null;

export interface LoadOsmResult {
  data: OsmCompactDataset | null;
  source: OsmLoadSource;
  error?: string;
}

function isValidOsmDataset(obj: unknown): obj is OsmCompactDataset {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as OsmCompactDataset;
  return Boolean(
    candidate.meta &&
      Array.isArray(candidate.roads) &&
      candidate.roads.length > 0 &&
      Array.isArray(candidate.buildings) &&
      candidate.buildings.length > 0,
  );
}

/**
 * Synchronous loader for immediate startup on Frame #1:
 * Uses memory cache -> localStorage cache -> embedded Vista Alegre OSM bundle.
 * Eliminates CORS/network race conditions in preview and offline PWA mode.
 */
export function loadVistaAlegreOsmSync(): LoadOsmResult {
  if (memoryCache) {
    return { data: memoryCache, source: memorySource || 'cache' };
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const cachedStr = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (cachedStr) {
        const parsed = JSON.parse(cachedStr);
        if (isValidOsmDataset(parsed)) {
          memoryCache = parsed;
          memorySource = 'cache';
          return { data: parsed, source: 'cache' };
        }
      }
    } catch {
      // Ignore cache parse failure
    }
  }

  if (isValidOsmDataset(embeddedOsmJson)) {
    memoryCache = embeddedOsmJson;
    memorySource = 'embedded';
    saveToLocalStorage(embeddedOsmJson);
    return { data: embeddedOsmJson, source: 'embedded' };
  }

  return { data: null, source: 'fallback_procedural', error: 'Embedded OSM dataset invalid' };
}

/**
 * Async loader with full priority chain:
 * memory -> localStorage -> local /data/vista-alegre-osm.json -> remote Firebase Hosting -> embedded bundle.
 */
export async function loadVistaAlegreOsmData(): Promise<LoadOsmResult> {
  if (memoryCache) {
    return { data: memoryCache, source: memorySource || 'cache' };
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const cachedStr = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (cachedStr) {
        const parsed = JSON.parse(cachedStr);
        if (isValidOsmDataset(parsed)) {
          memoryCache = parsed;
          memorySource = 'cache';
          return { data: parsed, source: 'cache' };
        }
      }
    } catch {
      // Ignore cache parse failure
    }
  }

  // 1. Try local static path (Firebase Hosting / production deploy)
  try {
    const resLocal = await fetch(LOCAL_URL, { cache: 'no-cache' });
    if (resLocal.ok) {
      const json = await resLocal.json();
      if (isValidOsmDataset(json)) {
        memoryCache = json;
        memorySource = 'local';
        saveToLocalStorage(json);
        return { data: json, source: 'local' };
      }
    }
  } catch {
    // Proceed to next source
  }

  // 2. Try remote hosted dataset if CORS allows
  try {
    const resRemote = await fetch(REMOTE_URL, { cache: 'default' });
    if (resRemote.ok) {
      const json = await resRemote.json();
      if (isValidOsmDataset(json)) {
        memoryCache = json;
        memorySource = 'remote';
        saveToLocalStorage(json);
        return { data: json, source: 'remote' };
      }
    }
  } catch {
    // CORS or offline: fall through cleanly to embedded bundle
  }

  // 3. Embedded compact OSM dataset fallback (guaranteed offline & CORS-free)
  if (isValidOsmDataset(embeddedOsmJson)) {
    memoryCache = embeddedOsmJson;
    memorySource = 'embedded';
    saveToLocalStorage(embeddedOsmJson);
    return { data: embeddedOsmJson, source: 'embedded' };
  }

  return { data: null, source: 'fallback_procedural', error: 'OSM dataset not reachable' };
}

function saveToLocalStorage(data: OsmCompactDataset): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota exceeded errors
  }
}

export function getCachedOsmData(): OsmCompactDataset | null {
  return memoryCache;
}
