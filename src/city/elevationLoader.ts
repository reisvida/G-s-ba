import { idbGet, idbSet } from './cityCacheDb';

export type ElevationSource = 'terrarium_aws' | 'open_meteo' | 'flat_fallback';

export interface ElevationGridData {
  version: 1;
  savedAt: number;
  source: ElevationSource;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cols: number;
  rows: number;
  elevationsMeters: number[]; // raw ASL meters, length = cols * rows
}

export interface ElevationModel {
  source: ElevationSource;
  cached: boolean;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cols: number;
  rows: number;
  exaggeration: number;
  baseElMeters: number;
  minElMeters: number;
  maxElMeters: number;
  waterLevelY: number;
  heightsY: Float32Array;
  sampleTerrainY: (x: number, z: number) => number;
  sampleNormal: (x: number, z: number) => [number, number, number];
  isRoadCorridor?: (x: number, z: number) => boolean;
}

// Shared Barra Mansa / Vista Alegre geographic reference origin
export const BARRA_MANSA_ORIGIN_LAT = -22.5102986;
export const BARRA_MANSA_ORIGIN_LON = -44.1957236;
export const BARRA_MANSA_COS_LAT = Math.cos((-22.525 * Math.PI) / 180);

const ELEV_CACHE_KEY = 'barra_mansa_elev_v1';
const ELEV_CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const GRID_MIN_X = -960;
const GRID_MAX_X = 3080;
const GRID_MIN_Z = -580;
const GRID_MAX_Z = 3980;
const GRID_COLS = 52;
const GRID_ROWS = 58;

let memoryElevGrid: ElevationGridData | null = null;

export function worldToLatLon(x: number, z: number): [number, number] {
  const lon = BARRA_MANSA_ORIGIN_LON + x / (111320 * BARRA_MANSA_COS_LAT);
  const lat = BARRA_MANSA_ORIGIN_LAT - z / 110540;
  return [lat, lon];
}

function latLonToTileFloat(lat: number, lon: number, zoom: number): { fx: number; fy: number } {
  const n = Math.pow(2, zoom);
  const fx = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const fy =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { fx, fy };
}

async function fetchTerrariumTile(
  z: number,
  tx: number,
  ty: number,
  timeoutMs: number,
): Promise<Uint8ClampedArray | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`;
    const res = await fetch(url, { signal: controller.signal, mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, 256, 256);
    bitmap.close();
    return ctx.getImageData(0, 0, 256, 256).data;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchTerrariumGrid(): Promise<ElevationGridData | null> {
  if (typeof window === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  const zoom = 13;
  const [latN, lonW] = worldToLatLon(GRID_MIN_X, GRID_MIN_Z);
  const [latS, lonE] = worldToLatLon(GRID_MAX_X, GRID_MAX_Z);

  const tl = latLonToTileFloat(latN, lonW, zoom);
  const br = latLonToTileFloat(latS, lonE, zoom);

  const minTx = Math.floor(tl.fx);
  const maxTx = Math.floor(br.fx);
  const minTy = Math.floor(tl.fy);
  const maxTy = Math.floor(br.fy);

  const tileCoords: { tx: number; ty: number; key: string }[] = [];
  for (let tx = minTx; tx <= maxTx; tx++) {
    for (let ty = minTy; ty <= maxTy; ty++) {
      tileCoords.push({ tx, ty, key: `${tx}_${ty}` });
    }
  }
  if (tileCoords.length === 0 || tileCoords.length > 9) return null;

  const tilePixels = new Map<string, Uint8ClampedArray>();
  const fetched = await Promise.all(
    tileCoords.map(async (tc) => ({
      key: tc.key,
      data: await fetchTerrariumTile(zoom, tc.tx, tc.ty, 5500),
    })),
  );

  for (const f of fetched) {
    if (!f.data) return null;
    tilePixels.set(f.key, f.data);
  }

  const elevationsMeters: number[] = new Array(GRID_COLS * GRID_ROWS).fill(380);
  for (let r = 0; r < GRID_ROWS; r++) {
    const z = GRID_MIN_Z + (r / (GRID_ROWS - 1)) * (GRID_MAX_Z - GRID_MIN_Z);
    for (let c = 0; c < GRID_COLS; c++) {
      const x = GRID_MIN_X + (c / (GRID_COLS - 1)) * (GRID_MAX_X - GRID_MIN_X);
      const [lat, lon] = worldToLatLon(x, z);
      const { fx, fy } = latLonToTileFloat(lat, lon, zoom);
      const tx = Math.floor(fx);
      const ty = Math.floor(fy);
      const pixels = tilePixels.get(`${tx}_${ty}`);
      if (!pixels) continue;

      const px = Math.max(0, Math.min(255, Math.floor((fx - tx) * 256)));
      const py = Math.max(0, Math.min(255, Math.floor((fy - ty) * 256)));
      const idx = (py * 256 + px) * 4;
      const red = pixels[idx];
      const green = pixels[idx + 1];
      const blue = pixels[idx + 2];
      const elev = red * 256 + green + blue / 256 - 32768;
      elevationsMeters[r * GRID_COLS + c] = Number(
        (Number.isFinite(elev) && elev > 50 && elev < 2500 ? elev : 380).toFixed(2),
      );
    }
  }

  return {
    version: 1,
    savedAt: Date.now(),
    source: 'terrarium_aws',
    minX: GRID_MIN_X,
    maxX: GRID_MAX_X,
    minZ: GRID_MIN_Z,
    maxZ: GRID_MAX_Z,
    cols: GRID_COLS,
    rows: GRID_ROWS,
    elevationsMeters,
  };
}

async function fetchOpenMeteoGrid(): Promise<ElevationGridData | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;

  const coarseCols = 18;
  const coarseRows = 20;
  const pts: { lat: number; lon: number }[] = [];
  for (let r = 0; r < coarseRows; r++) {
    const z = GRID_MIN_Z + (r / (coarseRows - 1)) * (GRID_MAX_Z - GRID_MIN_Z);
    for (let c = 0; c < coarseCols; c++) {
      const x = GRID_MIN_X + (c / (coarseCols - 1)) * (GRID_MAX_X - GRID_MIN_X);
      const [lat, lon] = worldToLatLon(x, z);
      pts.push({ lat: Number(lat.toFixed(5)), lon: Number(lon.toFixed(5)) });
    }
  }

  const batchSize = 90;
  const batches: { start: number; items: { lat: number; lon: number }[] }[] = [];
  for (let i = 0; i < pts.length; i += batchSize) {
    batches.push({ start: i, items: pts.slice(i, i + batchSize) });
  }

  const coarseElev = new Float32Array(pts.length);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);

  try {
    await Promise.all(
      batches.map(async (b) => {
        const lats = b.items.map((p) => p.lat).join(',');
        const lons = b.items.map((p) => p.lon).join(',');
        const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { elevation?: number[] };
        if (!Array.isArray(json.elevation) || json.elevation.length !== b.items.length) {
          throw new Error('Invalid Open-Meteo payload');
        }
        for (let k = 0; k < json.elevation.length; k++) {
          const val = json.elevation[k];
          coarseElev[b.start + k] = Number.isFinite(val) ? val : 380;
        }
      }),
    );
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }

  // Bilinearly upsample coarse grid to full GRID_COLS x GRID_ROWS
  const elevationsMeters: number[] = new Array(GRID_COLS * GRID_ROWS).fill(380);
  for (let r = 0; r < GRID_ROWS; r++) {
    const v = (r / (GRID_ROWS - 1)) * (coarseRows - 1);
    const r0 = Math.floor(v);
    const r1 = Math.min(coarseRows - 1, r0 + 1);
    const tv = v - r0;
    for (let c = 0; c < GRID_COLS; c++) {
      const u = (c / (GRID_COLS - 1)) * (coarseCols - 1);
      const c0 = Math.floor(u);
      const c1 = Math.min(coarseCols - 1, c0 + 1);
      const tu = u - c0;
      const e00 = coarseElev[r0 * coarseCols + c0];
      const e10 = coarseElev[r0 * coarseCols + c1];
      const e01 = coarseElev[r1 * coarseCols + c0];
      const e11 = coarseElev[r1 * coarseCols + c1];
      const e0 = e00 + (e10 - e00) * tu;
      const e1 = e01 + (e11 - e01) * tu;
      elevationsMeters[r * GRID_COLS + c] = Number((e0 + (e1 - e0) * tv).toFixed(2));
    }
  }

  return {
    version: 1,
    savedAt: Date.now(),
    source: 'open_meteo',
    minX: GRID_MIN_X,
    maxX: GRID_MAX_X,
    minZ: GRID_MIN_Z,
    maxZ: GRID_MAX_Z,
    cols: GRID_COLS,
    rows: GRID_ROWS,
    elevationsMeters,
  };
}

export async function loadBarraMansaElevation(
  onProgress?: (pct: number, label: string) => void,
): Promise<{ grid: ElevationGridData; cached: boolean }> {
  if (memoryElevGrid) {
    return { grid: memoryElevGrid, cached: true };
  }

  onProgress?.(46, 'Verificando cache de relevo…');
  const cached = await idbGet<ElevationGridData>(ELEV_CACHE_KEY);
  if (
    cached &&
    cached.version === 1 &&
    Date.now() - cached.savedAt < ELEV_CACHE_MAX_AGE_MS &&
    Array.isArray(cached.elevationsMeters) &&
    cached.elevationsMeters.length === cached.cols * cached.rows
  ) {
    memoryElevGrid = cached;
    return { grid: cached, cached: true };
  }

  onProgress?.(54, 'Baixando relevo real (AWS Terrarium)…');
  const terrarium = await fetchTerrariumGrid();
  if (terrarium) {
    memoryElevGrid = terrarium;
    void idbSet(ELEV_CACHE_KEY, terrarium);
    return { grid: terrarium, cached: false };
  }

  onProgress?.(62, 'Consultando Open-Meteo Elevation…');
  const openMeteo = await fetchOpenMeteoGrid();
  if (openMeteo) {
    memoryElevGrid = openMeteo;
    void idbSet(ELEV_CACHE_KEY, openMeteo);
    return { grid: openMeteo, cached: false };
  }

  // Safe flat terrain fallback (never breaks map load)
  const flat: ElevationGridData = {
    version: 1,
    savedAt: Date.now(),
    source: 'flat_fallback',
    minX: GRID_MIN_X,
    maxX: GRID_MAX_X,
    minZ: GRID_MIN_Z,
    maxZ: GRID_MAX_Z,
    cols: 12,
    rows: 12,
    elevationsMeters: new Array(144).fill(0),
  };
  return { grid: flat, cached: false };
}

function pointToSegDist(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
}

/**
 * Builds a smoothed bilinearly-interpolated terrain heightfield (max 1.1x exaggeration)
 * and carves riverbeds subtly below grassy riverbanks.
 */
export function buildElevationModel(
  grid: ElevationGridData,
  cached: boolean,
  riverPolylines: { pts: [number, number][]; width: number }[] = [],
): ElevationModel {
  const { cols, rows, minX, maxX, minZ, maxZ, elevationsMeters, source } = grid;
  const total = cols * rows;
  const exaggeration = source === 'flat_fallback' ? 1.0 : 1.1;

  if (source === 'flat_fallback') {
    const heightsY = new Float32Array(total);
    return {
      source,
      cached,
      minX,
      maxX,
      minZ,
      maxZ,
      cols,
      rows,
      exaggeration: 1.0,
      baseElMeters: 0,
      minElMeters: 0,
      maxElMeters: 0,
      waterLevelY: -0.6,
      heightsY,
      sampleTerrainY: () => 0,
      sampleNormal: () => [0, 1, 0],
      isRoadCorridor: () => false,
    };
  }

  let minEl = Infinity;
  let maxEl = -Infinity;
  const sorted = [...elevationsMeters].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i] < minEl) minEl = sorted[i];
    if (sorted[i] > maxEl) maxEl = sorted[i];
  }
  // Anchor low-ground valley floor (around 10th percentile) near y = 2.8m so rivers stay at y ~ 0.6m
  const valleyAnchorEl = sorted[Math.floor(sorted.length * 0.1)] ?? minEl;
  const baseElMeters = valleyAnchorEl - 2.8;

  // Convert to world Y with gentle 1.1x max exaggeration + clamp extreme spikes
  const rawY = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const rel = (elevationsMeters[i] - baseElMeters) * exaggeration;
    rawY[i] = Math.max(1.2, Math.min(82, rel));
  }

  // 2 passes of 3x3 Gaussian smoothing so urban streets drape smoothly without stepped artifacts
  let work = new Float32Array(rawY);
  let next = new Float32Array(total);
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        let wSum = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = Math.max(0, Math.min(rows - 1, r + dr));
          for (let dc = -1; dc <= 1; dc++) {
            const cc = Math.max(0, Math.min(cols - 1, c + dc));
            const w = dr === 0 && dc === 0 ? 4 : dr === 0 || dc === 0 ? 2 : 1;
            sum += work[rr * cols + cc] * w;
            wSum += w;
          }
        }
        next[r * cols + c] = sum / wSum;
      }
    }
    const tmp = work;
    work = next;
    next = tmp;
  }

  // Compute reference water level from river centerline heights
  const sampleRaw = (x: number, z: number) => {
    const u = Math.max(0, Math.min(cols - 1, ((x - minX) / (maxX - minX)) * (cols - 1)));
    const v = Math.max(0, Math.min(rows - 1, ((z - minZ) / (maxZ - minZ)) * (rows - 1)));
    const c0 = Math.floor(u);
    const r0 = Math.floor(v);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tu = u - c0;
    const tv = v - r0;
    const h0 = work[r0 * cols + c0] + (work[r0 * cols + c1] - work[r0 * cols + c0]) * tu;
    const h1 = work[r1 * cols + c0] + (work[r1 * cols + c1] - work[r1 * cols + c0]) * tu;
    return h0 + (h1 - h0) * tv;
  };

  let riverHeightAcc = 0;
  let riverHeightCount = 0;
  for (let i = 0; i < riverPolylines.length; i++) {
    const pts = riverPolylines[i].pts;
    for (let j = 0; j < pts.length; j += Math.max(1, Math.floor(pts.length / 8))) {
      riverHeightAcc += sampleRaw(pts[j][0], pts[j][1]);
      riverHeightCount++;
    }
  }
  const waterLevelY =
    riverHeightCount > 0 ? Math.max(0.8, riverHeightAcc / riverHeightCount - 1.65) : 1.0;

  // Gently depress grid cells right inside river channels so water surface is cleanly framed by grassy banks
  if (riverPolylines.length > 0) {
    for (let r = 0; r < rows; r++) {
      const z = minZ + (r / (rows - 1)) * (maxZ - minZ);
      for (let c = 0; c < cols; c++) {
        const x = minX + (c / (cols - 1)) * (maxX - minX);
        let minDist = Infinity;
        let riverHalfW = 28;
        for (let i = 0; i < riverPolylines.length; i++) {
          const rp = riverPolylines[i];
          const pts = rp.pts;
          for (let j = 0; j < pts.length - 1; j++) {
            const d = pointToSegDist(x, z, pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1]);
            if (d < minDist) {
              minDist = d;
              riverHalfW = rp.width * 0.5;
            }
          }
        }
        if (minDist < riverHalfW + 32) {
          const t = Math.max(0, Math.min(1, 1 - minDist / (riverHalfW + 32)));
          const smoothT = t * t * (3 - 2 * t);
          const bedY = waterLevelY - 1.7;
          const idx = r * cols + c;
          work[idx] = work[idx] * (1 - smoothT * 0.85) + bedY * (smoothT * 0.85);
        }
      }
    }
  }

  const heightsY = work;

  const sampleTerrainY = (x: number, z: number): number => {
    const u = Math.max(0, Math.min(cols - 1, ((x - minX) / (maxX - minX)) * (cols - 1)));
    const v = Math.max(0, Math.min(rows - 1, ((z - minZ) / (maxZ - minZ)) * (rows - 1)));
    const c0 = Math.floor(u);
    const r0 = Math.floor(v);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tu = u - c0;
    const tv = v - r0;
    const h0 = heightsY[r0 * cols + c0] + (heightsY[r0 * cols + c1] - heightsY[r0 * cols + c0]) * tu;
    const h1 = heightsY[r1 * cols + c0] + (heightsY[r1 * cols + c1] - heightsY[r1 * cols + c0]) * tu;
    return h0 + (h1 - h0) * tv;
  };

  const sampleNormal = (x: number, z: number): [number, number, number] => {
    const eps = 2.5;
    const hL = sampleTerrainY(x - eps, z);
    const hR = sampleTerrainY(x + eps, z);
    const hD = sampleTerrainY(x, z - eps);
    const hU = sampleTerrainY(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len];
  };

  return {
    source,
    cached,
    minX,
    maxX,
    minZ,
    maxZ,
    cols,
    rows,
    exaggeration,
    baseElMeters,
    minElMeters: Number(minEl.toFixed(1)),
    maxElMeters: Number(maxEl.toFixed(1)),
    waterLevelY: Number(waterLevelY.toFixed(2)),
    heightsY,
    sampleTerrainY,
    sampleNormal,
    isRoadCorridor: () => false,
  };
}

function pointToSegParamElev(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): { dist: number; t: number } {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - x1, pz - z1), t: 0 };
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return { dist: Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t)), t };
}

/**
 * Resamples elevation onto a ~16m grid and smoothly blends terrain height to match
 * each non-bridge road corridor within ~12m so hillsides never create embankments over streets.
 */
export function applyRoadCorridorFlattening(
  model: ElevationModel,
  segments: { x1: number; z1: number; x2: number; z2: number; width: number; isBridge?: boolean }[],
): ElevationModel {
  if (!segments || segments.length === 0) return model;

  const cols = 240;
  const rows = 270;
  const total = cols * rows;
  const { minX, maxX, minZ, maxZ } = model;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const cellW = spanX / (cols - 1);
  const cellH = spanZ / (rows - 1);

  const heightsY = new Float32Array(total);
  const roadDist = new Float32Array(total).fill(Infinity);
  const roadTargetY = new Float32Array(total);
  const roadHalfW = new Float32Array(total);
  const corridorMask = new Uint8Array(total);

  for (let r = 0; r < rows; r++) {
    const z = minZ + r * cellH;
    for (let c = 0; c < cols; c++) {
      const x = minX + c * cellW;
      heightsY[r * cols + c] = model.sampleTerrainY(x, z);
    }
  }

  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s];
    if (seg.isBridge) continue;
    const halfW = Math.max(2.5, seg.width * 0.5);
    const blendRad = halfW + 12.0;

    const minSX = Math.min(seg.x1, seg.x2) - blendRad;
    const maxSX = Math.max(seg.x1, seg.x2) + blendRad;
    const minSZ = Math.min(seg.z1, seg.z2) - blendRad;
    const maxSZ = Math.max(seg.z1, seg.z2) + blendRad;

    const c0 = Math.max(0, Math.floor(((minSX - minX) / spanX) * (cols - 1)));
    const c1 = Math.min(cols - 1, Math.ceil(((maxSX - minX) / spanX) * (cols - 1)));
    const r0 = Math.max(0, Math.floor(((minSZ - minZ) / spanZ) * (rows - 1)));
    const r1 = Math.min(rows - 1, Math.ceil(((maxSZ - minZ) / spanZ) * (rows - 1)));
    if (c1 < c0 || r1 < r0) continue;

    const y1 = model.sampleTerrainY(seg.x1, seg.z1);
    const y2 = model.sampleTerrainY(seg.x2, seg.z2);

    for (let r = r0; r <= r1; r++) {
      const wz = minZ + r * cellH;
      const rowOffset = r * cols;
      for (let c = c0; c <= c1; c++) {
        const wx = minX + c * cellW;
        const { dist, t } = pointToSegParamElev(wx, wz, seg.x1, seg.z1, seg.x2, seg.z2);
        const idx = rowOffset + c;
        if (dist <= blendRad && dist < roadDist[idx]) {
          roadDist[idx] = dist;
          roadTargetY[idx] = y1 + (y2 - y1) * t;
          roadHalfW[idx] = halfW;
        }
      }
    }
  }

  for (let i = 0; i < total; i++) {
    const d = roadDist[i];
    const hw = roadHalfW[i];
    if (d <= hw + 12.0) {
      if (model.source !== 'flat_fallback') {
        const flatEdge = hw + 2.0;
        if (d <= flatEdge) {
          heightsY[i] = roadTargetY[i];
        } else {
          const u = Math.max(0, Math.min(1, 1 - (d - flatEdge) / 10.0));
          const blend = u * u * (3 - 2 * u);
          heightsY[i] = heightsY[i] * (1 - blend) + roadTargetY[i] * blend;
        }
      }
      if (d <= hw + 2.6) {
        corridorMask[i] = 1;
      }
    }
  }

  const sampleTerrainY = (x: number, z: number): number => {
    if (model.source === 'flat_fallback') return 0;
    const u = Math.max(0, Math.min(cols - 1, ((x - minX) / spanX) * (cols - 1)));
    const v = Math.max(0, Math.min(rows - 1, ((z - minZ) / spanZ) * (rows - 1)));
    const c0 = Math.floor(u);
    const r0 = Math.floor(v);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tu = u - c0;
    const tv = v - r0;
    const h0 = heightsY[r0 * cols + c0] + (heightsY[r0 * cols + c1] - heightsY[r0 * cols + c0]) * tu;
    const h1 = heightsY[r1 * cols + c0] + (heightsY[r1 * cols + c1] - heightsY[r1 * cols + c0]) * tu;
    return h0 + (h1 - h0) * tv;
  };

  const sampleNormal = (x: number, z: number): [number, number, number] => {
    if (model.source === 'flat_fallback') return [0, 1, 0];
    const eps = 2.5;
    const hL = sampleTerrainY(x - eps, z);
    const hR = sampleTerrainY(x + eps, z);
    const hD = sampleTerrainY(x, z - eps);
    const hU = sampleTerrainY(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len];
  };

  const isRoadCorridor = (x: number, z: number): boolean => {
    const c = Math.max(0, Math.min(cols - 1, Math.round(((x - minX) / spanX) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((z - minZ) / spanZ) * (rows - 1))));
    return corridorMask[r * cols + c] === 1;
  };

  return {
    ...model,
    cols,
    rows,
    heightsY,
    sampleTerrainY,
    sampleNormal,
    isRoadCorridor,
  };
}
