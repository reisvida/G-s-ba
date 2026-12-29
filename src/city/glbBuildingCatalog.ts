import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { RealBuilding } from './osmTypes';

export type GlbBuildingTier =
  | 'house_common'
  | 'house_mid'
  | 'house_slope'
  | 'commercial'
  | 'apt_low'
  | 'apt_centro'
  | 'gas_poi';

export interface GlbBuildingSpec {
  id: string;
  kitAssetId: string;
  category: 'residencial' | 'comercial';
  fileName: string;
  filePath: string;
  tier: GlbBuildingTier;
  /** Raw GLB footprint width in model units */
  rawW: number;
  /** Raw GLB footprint depth in model units */
  rawD: number;
  /** Raw GLB height above ground datum */
  rawH: number;
  /** Ground alignment datum in raw GLB Y units (0 for casa_encosta whose foundation extends -0.30) */
  groundDatumY: number;
  /** Uniform base scale to match motorcycle/pickup/street proportions */
  baseScale: number;
  /** Collision body ratio relative to outer yard footprint */
  bodyRatio: number;
  /** World Y sink at anchor terrain height to prevent slope floating without burying doors */
  terrainSink: number;
}

/**
 * Exhaustive inventory of ALL 23 existing CC0 GLB building models in public/assets/models/.
 * No external URLs or invented assets are added.
 */
export const GLB_BUILDING_CATALOG: GlbBuildingSpec[] = [
  // --- Residential 1-2 story houses (14) ---
  {
    id: 'casa_simples',
    kitAssetId: 'kit_res_casa_simples',
    category: 'residencial',
    fileName: 'casa_simples.glb',
    filePath: '/assets/models/residencial/casa_simples.glb',
    tier: 'house_common',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.15,
    groundDatumY: 0,
    baseScale: 4.8,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
  {
    id: 'casa_simples_b',
    kitAssetId: 'kit_res_casa_simples_b',
    category: 'residencial',
    fileName: 'casa_simples_b.glb',
    filePath: '/assets/models/residencial/casa_simples_b.glb',
    tier: 'house_common',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.15,
    groundDatumY: 0,
    baseScale: 4.8,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
  {
    id: 'casa_simples_c',
    kitAssetId: 'kit_res_casa_simples_c',
    category: 'residencial',
    fileName: 'casa_simples_c.glb',
    filePath: '/assets/models/residencial/casa_simples_c.glb',
    tier: 'house_common',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.15,
    groundDatumY: 0,
    baseScale: 4.8,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
  {
    id: 'casa_simples_regular',
    kitAssetId: 'kit_res_casa_simples_regular',
    category: 'residencial',
    fileName: 'casa_simples_regular.glb',
    filePath: '/assets/models/residencial/casa_simples_regular.glb',
    tier: 'house_common',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.15,
    groundDatumY: 0,
    baseScale: 4.8,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
  {
    id: 'casa_simples_precario',
    kitAssetId: 'kit_res_casa_simples_precario',
    category: 'residencial',
    fileName: 'casa_simples_precario.glb',
    filePath: '/assets/models/residencial/casa_simples_precario.glb',
    tier: 'house_common',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.15,
    groundDatumY: 0,
    baseScale: 4.7,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
  {
    id: 'casa_economica',
    kitAssetId: 'kit_res_casa_economica',
    category: 'residencial',
    fileName: 'casa_economica.glb',
    filePath: '/assets/models/residencial/casa_economica.glb',
    tier: 'house_common',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 0.76,
    groundDatumY: 0,
    baseScale: 4.9,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
  {
    id: 'casa_media',
    kitAssetId: 'kit_res_casa_media',
    category: 'residencial',
    fileName: 'casa_media.glb',
    filePath: '/assets/models/residencial/casa_media.glb',
    tier: 'house_mid',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.04,
    groundDatumY: 0,
    baseScale: 5.0,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
  {
    id: 'casa_medio_alta',
    kitAssetId: 'kit_res_casa_medio_alta',
    category: 'residencial',
    fileName: 'casa_medio_alta.glb',
    filePath: '/assets/models/residencial/casa_medio_alta.glb',
    tier: 'house_mid',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 0.82,
    groundDatumY: 0,
    baseScale: 5.1,
    bodyRatio: 0.78,
    terrainSink: 0.16,
  },
  {
    id: 'casa_sobrado',
    kitAssetId: 'kit_res_casa_sobrado',
    category: 'residencial',
    fileName: 'casa_sobrado.glb',
    filePath: '/assets/models/residencial/casa_sobrado.glb',
    tier: 'house_mid',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.4,
    groundDatumY: 0,
    baseScale: 5.0,
    bodyRatio: 0.78,
    terrainSink: 0.16,
  },
  {
    id: 'casa_sotao',
    kitAssetId: 'kit_res_casa_sotao',
    category: 'residencial',
    fileName: 'casa_sotao.glb',
    filePath: '/assets/models/residencial/casa_sotao.glb',
    tier: 'house_mid',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.61,
    groundDatumY: 0,
    baseScale: 4.9,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
  {
    id: 'casa_terraco',
    kitAssetId: 'kit_res_casa_terraco',
    category: 'residencial',
    fileName: 'casa_terraco.glb',
    filePath: '/assets/models/residencial/casa_terraco.glb',
    tier: 'house_mid',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 2.1,
    groundDatumY: 0,
    baseScale: 4.9,
    bodyRatio: 0.78,
    terrainSink: 0.16,
  },
  {
    id: 'casa_madeira_sul',
    kitAssetId: 'kit_res_casa_madeira_sul',
    category: 'residencial',
    fileName: 'casa_madeira_sul.glb',
    filePath: '/assets/models/residencial/casa_madeira_sul.glb',
    tier: 'house_mid',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.32,
    groundDatumY: 0,
    baseScale: 4.9,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
  {
    id: 'casa_encosta',
    kitAssetId: 'kit_res_casa_encosta',
    category: 'residencial',
    fileName: 'casa_encosta.glb',
    filePath: '/assets/models/residencial/casa_encosta.glb',
    tier: 'house_slope',
    rawW: 2.0,
    rawD: 2.0,
    rawH: 1.66,
    groundDatumY: 0,
    baseScale: 4.7,
    bodyRatio: 0.74,
    terrainSink: 0.04,
  },
  {
    id: 'casa_alto_padrao',
    kitAssetId: 'kit_res_casa_alto_padrao',
    category: 'residencial',
    fileName: 'casa_alto_padrao.glb',
    filePath: '/assets/models/residencial/casa_alto_padrao.glb',
    tier: 'house_mid',
    rawW: 3.9,
    rawD: 3.9,
    rawH: 1.5,
    groundDatumY: 0,
    baseScale: 2.75,
    bodyRatio: 0.8,
    terrainSink: 0.16,
  },

  // --- Residential Apartment Blocks (5, used selectively on avenues & Centro) ---
  {
    id: 'predio_economico',
    kitAssetId: 'kit_res_predio_economico',
    category: 'residencial',
    fileName: 'predio_economico.glb',
    filePath: '/assets/models/residencial/predio_economico.glb',
    tier: 'apt_low',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.68,
    groundDatumY: 0,
    baseScale: 5.1,
    bodyRatio: 0.8,
    terrainSink: 0.18,
  },
  {
    id: 'predio_apartamentos',
    kitAssetId: 'kit_res_predio_apartamentos',
    category: 'residencial',
    fileName: 'predio_apartamentos.glb',
    filePath: '/assets/models/residencial/predio_apartamentos.glb',
    tier: 'apt_centro',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 2.84,
    groundDatumY: 0,
    baseScale: 5.3,
    bodyRatio: 0.82,
    terrainSink: 0.18,
  },
  {
    id: 'predio_apartamentos_regular',
    kitAssetId: 'kit_res_predio_apartamentos_regular',
    category: 'residencial',
    fileName: 'predio_apartamentos_regular.glb',
    filePath: '/assets/models/residencial/predio_apartamentos_regular.glb',
    tier: 'apt_centro',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 2.84,
    groundDatumY: 0,
    baseScale: 5.3,
    bodyRatio: 0.82,
    terrainSink: 0.18,
  },
  {
    id: 'predio_apartamentos_precario',
    kitAssetId: 'kit_res_predio_apartamentos_precario',
    category: 'residencial',
    fileName: 'predio_apartamentos_precario.glb',
    filePath: '/assets/models/residencial/predio_apartamentos_precario.glb',
    tier: 'apt_centro',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 2.84,
    groundDatumY: 0,
    baseScale: 5.3,
    bodyRatio: 0.82,
    terrainSink: 0.18,
  },
  {
    id: 'predio_alto',
    kitAssetId: 'kit_res_predio_alto',
    category: 'residencial',
    fileName: 'predio_alto.glb',
    filePath: '/assets/models/residencial/predio_alto.glb',
    tier: 'apt_centro',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 3.98,
    groundDatumY: 0,
    baseScale: 5.4,
    bodyRatio: 0.82,
    terrainSink: 0.18,
  },

  // --- Commercial Ground-Floor Shops (4) ---
  {
    id: 'loja_simples',
    kitAssetId: 'kit_com_loja_simples',
    category: 'comercial',
    fileName: 'loja_simples.glb',
    filePath: '/assets/models/comercial/loja_simples.glb',
    tier: 'commercial',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 1.0,
    groundDatumY: 0,
    baseScale: 5.1,
    bodyRatio: 0.78,
    terrainSink: 0.16,
  },
  {
    id: 'loja_esquina',
    kitAssetId: 'kit_com_loja_esquina',
    category: 'comercial',
    fileName: 'loja_esquina.glb',
    filePath: '/assets/models/comercial/loja_esquina.glb',
    tier: 'commercial',
    rawW: 1.92,
    rawD: 1.9,
    rawH: 1.24,
    groundDatumY: 0,
    baseScale: 5.1,
    bodyRatio: 0.78,
    terrainSink: 0.16,
  },
  {
    id: 'mercado',
    kitAssetId: 'kit_com_mercado',
    category: 'comercial',
    fileName: 'mercado.glb',
    filePath: '/assets/models/comercial/mercado.glb',
    tier: 'commercial',
    rawW: 1.9,
    rawD: 1.9,
    rawH: 0.93,
    groundDatumY: 0,
    baseScale: 5.2,
    bodyRatio: 0.8,
    terrainSink: 0.16,
  },
  {
    id: 'posto_combustivel',
    kitAssetId: 'kit_com_posto_combustivel',
    category: 'comercial',
    fileName: 'posto_combustivel.glb',
    filePath: '/assets/models/comercial/posto_combustivel.glb',
    tier: 'gas_poi',
    rawW: 1.91,
    rawD: 1.9,
    rawH: 1.14,
    groundDatumY: 0,
    baseScale: 5.8,
    bodyRatio: 0.76,
    terrainSink: 0.16,
  },
];

export const GLB_CATALOG_BY_ID = new Map<string, GlbBuildingSpec>(
  GLB_BUILDING_CATALOG.map((s) => [s.id, s]),
);

const COMMON_HOUSES = GLB_BUILDING_CATALOG.filter((s) => s.tier === 'house_common');
const MID_HOUSES = GLB_BUILDING_CATALOG.filter((s) => s.tier === 'house_mid');
const ALL_HOUSES = [...COMMON_HOUSES, ...MID_HOUSES];
const COMMERCIAL_SHOPS = GLB_BUILDING_CATALOG.filter((s) => s.tier === 'commercial');
const APT_LOW = GLB_BUILDING_CATALOG.filter((s) => s.tier === 'apt_low');
const APT_CENTRO = GLB_BUILDING_CATALOG.filter((s) => s.tier === 'apt_centro');

/**
 * Deterministic model selection matching neighborhood character:
 * - Sloped terrain -> casa_encosta
 * - Vista Alegre / residential side streets -> 1-2 story houses + small corner shops
 * - Main avenues -> higher share of ground-floor shops + occasional 3-story predio_economico
 * - Centro de Barra Mansa -> commercial storefronts + 3-5 story apartments + sobrados
 */
export function pickGlbSpecForAnchor(
  hash01: number,
  ctx: {
    inCentro: boolean;
    isMainAvenue: boolean;
    isSteepSlope: boolean;
    isCommercialHint?: boolean;
  },
): GlbBuildingSpec {
  const h = Math.max(0, Math.min(0.999999, hash01));

  if (ctx.isSteepSlope && !ctx.inCentro) {
    return GLB_CATALOG_BY_ID.get('casa_encosta')!;
  }

  if (ctx.inCentro) {
    if (h < 0.38 || ctx.isCommercialHint) {
      return COMMERCIAL_SHOPS[Math.floor(((h * 17) % 1) * COMMERCIAL_SHOPS.length)];
    }
    if (h < 0.68) {
      const pool = [...APT_LOW, ...APT_CENTRO];
      return pool[Math.floor(((h * 29) % 1) * pool.length)];
    }
    return MID_HOUSES[Math.floor(((h * 31) % 1) * MID_HOUSES.length)];
  }

  if (ctx.isMainAvenue) {
    if (h < 0.32 || ctx.isCommercialHint) {
      return COMMERCIAL_SHOPS[Math.floor(((h * 19) % 1) * COMMERCIAL_SHOPS.length)];
    }
    if (h < 0.42) {
      return APT_LOW[0];
    }
    return ALL_HOUSES[Math.floor(((h * 37) % 1) * ALL_HOUSES.length)];
  }

  // Residential neighborhoods (Vista Alegre, Boa Sorte, Ano Bom)
  if (ctx.isCommercialHint || h < 0.1) {
    return COMMERCIAL_SHOPS[Math.floor(((h * 23) % 1) * COMMERCIAL_SHOPS.length)];
  }
  if (h < 0.16) {
    return GLB_CATALOG_BY_ID.get('casa_encosta')!;
  }
  return ALL_HOUSES[Math.floor(((h * 41) % 1) * ALL_HOUSES.length)];
}

export interface SharedGlbAssetLoader {
  loadAsset: (id: any) => Promise<{
    source: string;
    gltf: GLTF | null;
  }>;
}

interface GlbPrototypePool {
  spec: GlbBuildingSpec;
  geometry: THREE.BufferGeometry | null;
  mesh: THREE.InstancedMesh | null;
  capacity: number;
  loadFailed: boolean;
}

export interface GlbInstancedCityHandle {
  group: THREE.Group;
  loadedPrototypeIds: string[];
  failedPrototypeIds: string[];
  updateVisible: (
    px: number,
    pz: number,
    maxDist: number,
    maxInstances: number,
    camPosX?: number,
    camPosZ?: number,
    camFwdX?: number,
    camFwdZ?: number,
  ) => number;
  dispose: () => void;
}

export interface BakeGlbGeometryOptions {
  baseScale: number;
  rotationY?: number;
  centerXZ?: boolean;
  useZeroDatumY?: boolean;
}

/**
 * Merges a loaded GLB scene into a single vertex-colored BufferGeometry:
 * - Preserves exact solid PBR material colors from each primitive
 * - Optionally centers XZ at (0, 0), aligns Y to datumY, rotates around Y, and applies baseScale.
 */
export function bakeGlbSceneToGeometry(
  gltf: GLTF,
  options: BakeGlbGeometryOptions,
): THREE.BufferGeometry | null {
  gltf.scene.updateMatrixWorld(true);

  const rawBox = new THREE.Box3();
  let hasMeshes = false;
  gltf.scene.traverse((obj) => {
    if (obj.name === 'Shadow' || !obj.visible) return;
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      if (!mesh.geometry) return;
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        const b = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
        rawBox.union(b);
        hasMeshes = true;
      }
    }
  });

  if (!hasMeshes || rawBox.isEmpty()) return null;

  const centerXZ = options.centerXZ ?? true;
  const centerX = centerXZ ? (rawBox.min.x + rawBox.max.x) * 0.5 : 0;
  const centerZ = centerXZ ? (rawBox.min.z + rawBox.max.z) * 0.5 : 0;
  const datumY = options.useZeroDatumY ? 0 : rawBox.min.y;
  const s = options.baseScale;
  const rotY = options.rotationY ?? Math.PI;
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const vTmp = new THREE.Vector3();
  const nTmp = new THREE.Vector3();
  const nMat = new THREE.Matrix3();
  const white = new THREE.Color(0xffffff);

  const readMatColor = (mat: THREE.Material | null | undefined, out: THREE.Color) => {
    if (mat && 'color' in mat && (mat as THREE.MeshStandardMaterial).color) {
      out.copy((mat as THREE.MeshStandardMaterial).color);
    } else {
      out.copy(white);
    }
  };

  const cTmp = new THREE.Color();

  gltf.scene.traverse((obj) => {
    if (obj.name === 'Shadow' || !obj.visible) return;
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.geometry) return;

    const srcGeo = mesh.geometry;
    const nonIdx = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo;
    if (!nonIdx.attributes.normal) {
      nonIdx.computeVertexNormals();
    }

    const posAttr = nonIdx.attributes.position as THREE.BufferAttribute;
    const normAttr = nonIdx.attributes.normal as THREE.BufferAttribute | undefined;
    const colAttr = nonIdx.attributes.color as THREE.BufferAttribute | undefined;
    const vertCount = posAttr.count;

    nMat.getNormalMatrix(mesh.matrixWorld);

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups =
      nonIdx.groups && nonIdx.groups.length > 0
        ? nonIdx.groups
        : [{ start: 0, count: vertCount, materialIndex: 0 }];

    for (let gi = 0; gi < groups.length; gi++) {
      const grp = groups[gi];
      const mat = mats[grp.materialIndex ?? 0] ?? mats[0];
      readMatColor(mat, cTmp);

      const end = Math.min(vertCount, grp.start + grp.count);
      for (let i = grp.start; i < end; i++) {
        vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
        const lx = (vTmp.x - centerX) * s;
        const ly = (vTmp.y - datumY) * s;
        const lz = (vTmp.z - centerZ) * s;
        const x = lx * cosY + lz * sinY;
        const z = -lx * sinY + lz * cosY;
        positions.push(x, ly, z);

        if (normAttr) {
          nTmp.fromBufferAttribute(normAttr, i).applyMatrix3(nMat).normalize();
          const rnx = nTmp.x * cosY + nTmp.z * sinY;
          const rnz = -nTmp.x * sinY + nTmp.z * cosY;
          normals.push(rnx, nTmp.y, rnz);
        } else {
          normals.push(0, 1, 0);
        }

        if (colAttr) {
          colors.push(cTmp.r * colAttr.getX(i), cTmp.g * colAttr.getY(i), cTmp.b * colAttr.getZ(i));
        } else {
          colors.push(cTmp.r, cTmp.g, cTmp.b);
        }
      }
    }

    if (nonIdx !== srcGeo) {
      nonIdx.dispose();
    }
  });

  if (positions.length === 0) return null;

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

function bakeGlbToSingleGeometry(
  gltf: GLTF,
  spec: GlbBuildingSpec,
): THREE.BufferGeometry | null {
  return bakeGlbSceneToGeometry(gltf, {
    baseScale: spec.baseScale,
    rotationY: Math.PI,
    centerXZ: true,
    useZeroDatumY: spec.id === 'casa_encosta',
  });
}

async function fetchLocalGlbFallback(
  loader: GLTFLoader,
  filePath: string,
): Promise<GLTF | null> {
  try {
    const head = await fetch(filePath, { method: 'HEAD' });
    const ct = (head.headers.get('content-type') || '').toLowerCase();
    if (!head.ok || ct.includes('text/html')) {
      return null;
    }
    return await new Promise<GLTF>((resolve, reject) => {
      loader.load(filePath, resolve, undefined, reject);
    });
  } catch {
    return null;
  }
}

/**
 * Loads only the needed CC0 GLB prototypes (deduplicated via ModelAssetManager when provided),
 * creates shared InstancedMesh pools (ZERO fallback boxes if any GLB fails!), and manages fast spatial culling.
 */
export async function buildGlbInstancedCity(
  buildings: RealBuilding[],
  sharedLoader?: SharedGlbAssetLoader,
): Promise<GlbInstancedCityHandle> {
  const group = new THREE.Group();
  group.name = 'RealGlbBuildings';

  const usedSpecIds = new Set<string>();
  for (let i = 0; i < buildings.length; i++) {
    usedSpecIds.add(buildings[i].glbId);
  }
  const activeSpecs = GLB_BUILDING_CATALOG.filter((s) => usedSpecIds.has(s.id));

  const sharedMaterial = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.FrontSide,
  });

  const directLoader = sharedLoader ? null : new GLTFLoader();
  const poolsBySpecId = new Map<string, GlbPrototypePool>();
  const loadedPrototypeIds: string[] = [];
  const failedPrototypeIds: string[] = [];

  const POOL_CAPACITY = 96;

  // Load used GLBs in parallel (bounded concurrency of 6 for mobile friendliness)
  let cursor = 0;
  const workerCount = Math.min(6, activeSpecs.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < activeSpecs.length) {
      const spec = activeSpecs[cursor++];
      let gltf: GLTF | null = null;
      try {
        if (sharedLoader) {
          const rec = await sharedLoader.loadAsset(spec.kitAssetId);
          if (rec && rec.source !== 'procedural' && rec.gltf) {
            gltf = rec.gltf;
          }
        } else if (directLoader) {
          gltf = await fetchLocalGlbFallback(directLoader, spec.filePath);
        }
      } catch (err) {
        console.error(`[RealCityGLB] Erro ao carregar ${spec.filePath}:`, err);
      }

      if (!gltf) {
        console.error(
          `[RealCityGLB] Modelo GLB ausente ou inválido (${spec.filePath}) — instâncias ocultadas sem fallback em caixa.`,
        );
        failedPrototypeIds.push(spec.id);
        poolsBySpecId.set(spec.id, {
          spec,
          geometry: null,
          mesh: null,
          capacity: 0,
          loadFailed: true,
        });
        continue;
      }

      const geo = bakeGlbToSingleGeometry(gltf, spec);
      if (!geo) {
        console.error(
          `[RealCityGLB] Geometria vazia em ${spec.filePath} — instâncias ocultadas sem fallback em caixa.`,
        );
        failedPrototypeIds.push(spec.id);
        poolsBySpecId.set(spec.id, {
          spec,
          geometry: null,
          mesh: null,
          capacity: 0,
          loadFailed: true,
        });
        continue;
      }

      const mesh = new THREE.InstancedMesh(geo, sharedMaterial, POOL_CAPACITY);
      mesh.name = `GLB_${spec.id}`;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      group.add(mesh);

      loadedPrototypeIds.push(spec.id);
      poolsBySpecId.set(spec.id, {
        spec,
        geometry: geo,
        mesh,
        capacity: POOL_CAPACITY,
        loadFailed: false,
      });
    }
  });
  await Promise.all(workers);

  // Spatial bucket index for O(1) visibility queries across thousands of placed GLBs
  const CULL_CELL = 64;
  const spatialBuckets = new Map<string, number[]>();
  const buildingPoolLookup: (GlbPrototypePool | null)[] = new Array(buildings.length);

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    buildingPoolLookup[i] = poolsBySpecId.get(b.glbId) ?? null;
    const gx = Math.floor(b.centerX / CULL_CELL);
    const gz = Math.floor(b.centerZ / CULL_CELL);
    const k = `${gx}_${gz}`;
    let arr = spatialBuckets.get(k);
    if (!arr) {
      arr = [];
      spatialBuckets.set(k, arr);
    }
    arr.push(i);
  }

  const allPools = Array.from(poolsBySpecId.values()).filter((p) => p.mesh !== null);
  const dummy = new THREE.Object3D();
  const candidates: { idx: number; distSq: number }[] = [];

  let lastPx = NaN;
  let lastPz = NaN;
  let lastMaxDist = -1;
  let lastMaxInstances = -1;
  let lastFwdX = NaN;
  let lastFwdZ = NaN;

  const updateVisible = (
    px: number,
    pz: number,
    maxDist: number,
    maxInstances: number,
    camPosX?: number,
    camPosZ?: number,
    camFwdX?: number,
    camFwdZ?: number,
  ): number => {
    const hasCam =
      typeof camPosX === 'number' &&
      typeof camPosZ === 'number' &&
      typeof camFwdX === 'number' &&
      typeof camFwdZ === 'number';
    const fwdDotChange =
      hasCam && !Number.isNaN(lastFwdX)
        ? camFwdX! * lastFwdX + camFwdZ! * lastFwdZ
        : 1;

    if (
      maxDist === lastMaxDist &&
      maxInstances === lastMaxInstances &&
      Math.hypot(px - lastPx, pz - lastPz) < 10 &&
      fwdDotChange > 0.96
    ) {
      let totalCur = 0;
      for (let i = 0; i < allPools.length; i++) {
        totalCur += allPools[i].mesh!.count;
      }
      return totalCur;
    }

    lastPx = px;
    lastPz = pz;
    lastMaxDist = maxDist;
    lastMaxInstances = maxInstances;
    if (hasCam) {
      lastFwdX = camFwdX!;
      lastFwdZ = camFwdZ!;
    }

    const rSq = maxDist * maxDist;
    const nearAllSq = 54 * 54;
    const cellSpan = Math.ceil(maxDist / CULL_CELL);
    const cgx = Math.floor(px / CULL_CELL);
    const cgz = Math.floor(pz / CULL_CELL);

    candidates.length = 0;

    for (let gx = cgx - cellSpan; gx <= cgx + cellSpan; gx++) {
      for (let gz = cgz - cellSpan; gz <= cgz + cellSpan; gz++) {
        const list = spatialBuckets.get(`${gx}_${gz}`);
        if (!list) continue;
        for (let li = 0; li < list.length; li++) {
          const idx = list[li];
          const pool = buildingPoolLookup[idx];
          if (!pool || !pool.mesh) continue;
          const b = buildings[idx];
          const dx = b.centerX - px;
          const dz = b.centerZ - pz;
          const dSq = dx * dx + dz * dz;
          if (dSq > rSq) continue;

          // Keep everything within 54m around vehicle; beyond 54m cull behind camera cone
          if (hasCam && dSq > nearAllSq) {
            const cdx = b.centerX - camPosX!;
            const cdz = b.centerZ - camPosZ!;
            const cLen = Math.hypot(cdx, cdz) || 1;
            const dot = (cdx * camFwdX! + cdz * camFwdZ!) / cLen;
            if (dot < -0.22) continue;
          }

          candidates.push({ idx, distSq: dSq });
        }
      }
    }

    if (candidates.length > maxInstances) {
      candidates.sort((a, b) => a.distSq - b.distSq);
      candidates.length = maxInstances;
    }

    for (let i = 0; i < allPools.length; i++) {
      allPools[i].mesh!.count = 0;
    }

    let placedTotal = 0;
    for (let i = 0; i < candidates.length; i++) {
      const b = buildings[candidates[i].idx];
      const pool = buildingPoolLookup[candidates[i].idx]!;
      const mesh = pool.mesh!;
      const slot = mesh.count;
      if (slot >= pool.capacity) continue;

      dummy.position.set(b.centerX, b.baseY, b.centerZ);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.scale, b.scale, b.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(slot, dummy.matrix);
      mesh.count = slot + 1;
      placedTotal++;
    }

    for (let i = 0; i < allPools.length; i++) {
      const m = allPools[i].mesh!;
      if (m.count > 0) {
        m.visible = true;
        m.instanceMatrix.needsUpdate = true;
      } else {
        m.visible = false;
      }
    }

    return placedTotal;
  };

  const dispose = () => {
    for (let i = 0; i < allPools.length; i++) {
      const p = allPools[i];
      p.geometry?.dispose();
      if (p.mesh) {
        group.remove(p.mesh);
        p.mesh.dispose();
      }
    }
    sharedMaterial.dispose();
    poolsBySpecId.clear();
  };

  return {
    group,
    loadedPrototypeIds,
    failedPrototypeIds,
    updateVisible,
    dispose,
  };
}
