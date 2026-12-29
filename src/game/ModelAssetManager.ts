import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Central Blender & CC0 Urban Kit GLB/GLTF asset registry & async loader with mandatory procedural fallback.
 * - Uses Three.js official GLTFLoader
 * - Tries local binary in /assets/models/ first, then optional GitHub raw URL if missing, then procedural fallback
 * - Checks Content-Type via HEAD first so Vite's SPA HTML fallback never triggers parse crashes
 * - Limits concurrent downloads (mobile friendly) and caches parsed GLTF templates across clones
 *
 * CC0-1.0 Low-Poly City Kit Source:
 * https://github.com/kayquer/kit-cidade-lowpoly (branch: main, 46 GLB models)
 *
 * CC0-1.0 Rally & Street Cars Source:
 * https://github.com/kayquer/rally-cars-low-poly-3d-models (branch: main, 12 urban GLB models)
 *
 * CC0-1.0 Quaternius Rigged Animated Characters Source:
 * https://github.com/Yametech12/ghostname-3d-assets (branch: main, 8 local GLBs em public/assets/models/personagens/)
 */
export const KIT_REMOTE_BASE_URL =
  'https://raw.githubusercontent.com/kayquer/kit-cidade-lowpoly/main/models';
export const RALLY_CARS_REMOTE_BASE_URL =
  'https://raw.githubusercontent.com/kayquer/rally-cars-low-poly-3d-models/main/models';
export const QUATERNIUS_CHARS_REMOTE_BASE_URL =
  'https://raw.githubusercontent.com/Yametech12/ghostname-3d-assets/main/models';

export type ModelAssetId =
  | 'player_courier'
  | 'motorcycle_cg125'
  | 'utility_car'
  | 'gas_cylinder_p13'
  | 'house_base'
  | 'shop_base'
  | 'building_tower'
  | 'street_lamp'
  | 'tree_urban'
  | 'prop_cone'
  | 'prop_crate';

export type KitCategory =
  | 'residencial'
  | 'ruas'
  | 'comercial'
  | 'veiculos'
  | 'vegetacao'
  | 'mobiliario'
  | 'props';

export type KitAssetId =
  // residencial (19)
  | 'kit_res_casa_alto_padrao'
  | 'kit_res_casa_economica'
  | 'kit_res_casa_encosta'
  | 'kit_res_casa_madeira_sul'
  | 'kit_res_casa_media'
  | 'kit_res_casa_medio_alta'
  | 'kit_res_casa_simples'
  | 'kit_res_casa_simples_b'
  | 'kit_res_casa_simples_c'
  | 'kit_res_casa_simples_precario'
  | 'kit_res_casa_simples_regular'
  | 'kit_res_casa_sobrado'
  | 'kit_res_casa_sotao'
  | 'kit_res_casa_terraco'
  | 'kit_res_predio_alto'
  | 'kit_res_predio_apartamentos'
  | 'kit_res_predio_apartamentos_precario'
  | 'kit_res_predio_apartamentos_regular'
  | 'kit_res_predio_economico'
  // ruas (21)
  | 'kit_ruas_asfalto_cruzamento'
  | 'kit_ruas_asfalto_curva'
  | 'kit_ruas_asfalto_faixa_pedestre'
  | 'kit_ruas_asfalto_ponta'
  | 'kit_ruas_asfalto_reta'
  | 'kit_ruas_asfalto_t'
  | 'kit_ruas_avenida_canteiro'
  | 'kit_ruas_calcada'
  | 'kit_ruas_ciclovia'
  | 'kit_ruas_estacionamento'
  | 'kit_ruas_passagem_nivel'
  | 'kit_ruas_ponte'
  | 'kit_ruas_ponte_terra'
  | 'kit_ruas_praca'
  | 'kit_ruas_praca_pedagio'
  | 'kit_ruas_rotatoria'
  | 'kit_ruas_terra_curva'
  | 'kit_ruas_terra_reta'
  | 'kit_ruas_transicao_asfalto_terra'
  | 'kit_ruas_trilho_curva'
  | 'kit_ruas_trilho_reta'
  // comercial (5)
  | 'kit_com_estacao_gas'
  | 'kit_com_loja_esquina'
  | 'kit_com_loja_simples'
  | 'kit_com_mercado'
  | 'kit_com_posto_combustivel'
  // vegetacao (3)
  | 'kit_veg_ipe_amarelo'
  | 'kit_veg_araucaria'
  | 'kit_veg_buriti'
  // mobiliario (6)
  | 'kit_mob_poste_luz'
  | 'kit_mob_banco_praca'
  | 'kit_mob_ponto_onibus'
  | 'kit_mob_placa_pare'
  | 'kit_mob_lixeira'
  | 'kit_mob_hidrante'
  // props (2)
  | 'kit_prop_botijao_p13'
  | 'kit_prop_cone_transito'
  // veiculos (4)
  | 'kit_vei_carro'
  | 'kit_vei_taxi'
  | 'kit_vei_carro_eletrico'
  | 'kit_vei_caminhao';

export type RallyVehicleAssetId =
  // hatch (3)
  | 'street_hatchback_cocada'
  | 'street_hatchback_brigadeiro'
  | 'street_hatchback_jujuba'
  // sedan / wagon (2)
  | 'rally_sedan_quindim'
  | 'street_wagon_rapadura'
  // SUV (2)
  | 'rally_suv_cateto'
  | 'rally_suv_pamonha'
  // pickup (2)
  | 'rally_pickup_cuscuz'
  | 'rally_pickup_riacho'
  // van / minivan (3)
  | 'rally_van_cafune'
  | 'street_minivan_pudim'
  | 'rally_van_correio'
  // motorcycle manifest slots (local optional GLBs; automatic procedural fallback)
  | 'moto_entregador'
  | 'moto_trafego'
  // Featured Mint showcase slots (only manifest + procedural fallback when no verified CC0 URL exists)
  | 'carro_destaque'
  | 'moto_destaque';

export type PersonagemAssetId =
  | 'char_casual_male'
  | 'char_casual_female'
  | 'char_casual2_male'
  | 'char_casual2_female'
  | 'char_casual3_male'
  | 'char_worker_male'
  | 'char_worker_female'
  | 'char_oldclassy_female';

export const PERSONAGEM_ASSET_IDS: PersonagemAssetId[] = [
  'char_casual_male',
  'char_casual_female',
  'char_casual2_male',
  'char_casual2_female',
  'char_casual3_male',
  'char_worker_male',
  'char_worker_female',
  'char_oldclassy_female',
];

export type AnyAssetId =
  | ModelAssetId
  | KitAssetId
  | RallyVehicleAssetId
  | PersonagemAssetId;

export interface VehicleGlbRig {
  wheels: THREE.Object3D[];
  frontWheels: THREE.Object3D[];
  doorsL: THREE.Object3D[];
  doorsR: THREE.Object3D[];
  headlightMat: THREE.MeshStandardMaterial | null;
  taillightMat: THREE.MeshStandardMaterial | null;
}

export interface ModelAssetManifestEntry {
  id: AnyAssetId;
  label: string;
  path: string;
  remoteUrl?: string;
  kitCategory?: KitCategory;
  priority?: 'high' | 'normal' | 'low';
  scale: number;
  groundOffsetY: number;
  rotationY: number;
  castShadow: boolean;
  receiveShadow: boolean;
  expectedAnimations?: string[];
}

function kitEntry(
  id: KitAssetId,
  category: KitCategory,
  fileBase: string,
  label: string,
  scale: number,
  priority: 'high' | 'normal' | 'low' = 'normal',
  groundOffsetY = 0,
): ModelAssetManifestEntry {
  return {
    id,
    label,
    kitCategory: category,
    path: `/assets/models/${category}/${fileBase}.glb`,
    remoteUrl: `${KIT_REMOTE_BASE_URL}/${category}/${fileBase}.glb`,
    priority,
    scale,
    groundOffsetY,
    rotationY: Math.PI, // kit fronts face -Z; rotate 180 deg to face +Z world forward
    castShadow: true,
    receiveShadow: true,
  };
}

function rallyCarEntry(
  id: RallyVehicleAssetId,
  label: string,
  scale: number,
  priority: 'high' | 'normal' | 'low' = 'high',
): ModelAssetManifestEntry {
  return {
    id,
    label,
    kitCategory: 'veiculos',
    path: `/assets/models/veiculos/${id}.glb`,
    remoteUrl: `${RALLY_CARS_REMOTE_BASE_URL}/${id}.glb`,
    priority,
    scale,
    groundOffsetY: 0.045, // tire bottoms sit at y=0; rest cleanly on asphalt surface (+0.045)
    rotationY: 0, // rally/street cars already face +Z forward
    castShadow: true,
    receiveShadow: true,
  };
}

function quaterniusCharEntry(
  id: PersonagemAssetId,
  fileBase: string,
  label: string,
  scale: number,
  priority: 'high' | 'normal' | 'low' = 'normal',
): ModelAssetManifestEntry {
  return {
    id,
    label,
    path: `/assets/models/personagens/${fileBase}.glb`,
    remoteUrl: `${QUATERNIUS_CHARS_REMOTE_BASE_URL}/${fileBase}.glb`,
    priority,
    scale,
    groundOffsetY: 0.01, // raw minY is -0.019m -> scaled by ~0.52 rests feet flush on Y=0
    rotationY: 0, // Quaternius armature knee PoleTarget faces +Z
    castShadow: true,
    receiveShadow: true,
    expectedAnimations: ['idle', 'walk', 'run', 'sitdown', 'standup', 'victory', 'recievehit'],
  };
}

export const MODEL_ASSET_MANIFEST: ModelAssetManifestEntry[] = [
  // === Custom Blender Slots ===
  {
    id: 'player_courier',
    label: 'Entregador de Gás',
    path: '/assets/models/player_courier.glb',
    priority: 'high',
    scale: 1.0,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
    expectedAnimations: ['idle', 'dirigir', 'descer', 'andar', 'carregar', 'entregar'],
  },
  {
    id: 'motorcycle_cg125',
    label: 'Moto de Entrega',
    path: '/assets/models/motorcycle_cg125.glb',
    priority: 'high',
    scale: 1.0,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  {
    id: 'utility_car',
    label: 'Picape Utilitária de Gás',
    path: '/assets/models/utility_car.glb',
    priority: 'high',
    scale: 1.0,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  {
    id: 'gas_cylinder_p13',
    label: 'Botijão P13 (CC0 GLB)',
    path: '/assets/models/props/botijao_p13.glb',
    remoteUrl: 'https://raw.githubusercontent.com/kayquer/kit-props-brasil-lowpoly/main/models/rua/botijao.glb',
    priority: 'high',
    scale: 1.88,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  {
    id: 'house_base',
    label: 'Casa Residencial',
    path: '/assets/models/house_base.glb',
    priority: 'low',
    scale: 1.0,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  {
    id: 'shop_base',
    label: 'Loja Comercial',
    path: '/assets/models/shop_base.glb',
    priority: 'low',
    scale: 1.0,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  {
    id: 'building_tower',
    label: 'Prédio Urbano',
    path: '/assets/models/building_tower.glb',
    priority: 'low',
    scale: 1.0,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  {
    id: 'street_lamp',
    label: 'Poste de Iluminação (CC0 GLB)',
    path: '/assets/models/mobiliario/poste_luz.glb',
    remoteUrl: `${KIT_REMOTE_BASE_URL}/mobiliario/poste_luz.glb`,
    priority: 'low',
    scale: 3.2,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: false,
    receiveShadow: false,
  },
  {
    id: 'tree_urban',
    label: 'Árvore Urbana Ipê (CC0 GLB)',
    path: '/assets/models/vegetacao/ipe_amarelo.glb',
    remoteUrl: `${KIT_REMOTE_BASE_URL}/vegetacao/ipe_amarelo.glb`,
    priority: 'low',
    scale: 3.4,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: false,
    receiveShadow: false,
  },
  {
    id: 'prop_cone',
    label: 'Cone de Trânsito (CC0 GLB)',
    path: '/assets/models/props/cone_transito.glb',
    remoteUrl: 'https://raw.githubusercontent.com/kayquer/kit-props-brasil-lowpoly/main/models/rua/cone_transito.glb',
    priority: 'low',
    scale: 2.7,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: false,
    receiveShadow: false,
  },
  {
    id: 'prop_crate',
    label: 'Caixa de Entrega',
    path: '/assets/models/prop_crate.glb',
    priority: 'low',
    scale: 1.0,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },

  // === CC0 Rally & Street Cars (12 GLBs locais em public/assets/models/veiculos/) ===
  // Hatch (3)
  rallyCarEntry('street_hatchback_cocada', 'Hatch Cocada (CC0)', 1.12, 'high'),
  rallyCarEntry('street_hatchback_brigadeiro', 'Hatch Brigadeiro (CC0)', 1.06, 'high'),
  rallyCarEntry('street_hatchback_jujuba', 'Hatch Jujuba (CC0)', 1.12, 'high'),
  // Sedan / Wagon (2)
  rallyCarEntry('rally_sedan_quindim', 'Sedan Quindim (CC0)', 1.08, 'high'),
  rallyCarEntry('street_wagon_rapadura', 'Perua Rapadura (CC0)', 1.08, 'high'),
  // SUV (2)
  rallyCarEntry('rally_suv_cateto', 'SUV Cateto (CC0)', 1.14, 'high'),
  rallyCarEntry('rally_suv_pamonha', 'SUV Pamonha (CC0)', 1.14, 'high'),
  // Pickup (2)
  rallyCarEntry('rally_pickup_cuscuz', 'Picape Cuscuz (CC0)', 1.12, 'high'),
  rallyCarEntry('rally_pickup_riacho', 'Picape Riacho (CC0)', 1.12, 'high'),
  // Van / Minivan (3)
  rallyCarEntry('rally_van_cafune', 'Van Cafuné (CC0)', 1.18, 'high'),
  rallyCarEntry('street_minivan_pudim', 'Minivan Pudim (CC0)', 1.16, 'high'),
  rallyCarEntry('rally_van_correio', 'Van Correio (CC0)', 1.12, 'high'),
  // Motos (apenas manifesto local — fallback procedural detalhado quando .glb ausente)
  {
    id: 'moto_entregador',
    label: 'Moto de Entrega (Slot GLB)',
    kitCategory: 'veiculos',
    path: '/assets/models/veiculos/moto_entregador.glb',
    priority: 'low',
    scale: 1.0,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  {
    id: 'moto_trafego',
    label: 'Moto de Tráfego (Slot GLB)',
    kitCategory: 'veiculos',
    path: '/assets/models/veiculos/moto_trafego.glb',
    priority: 'low',
    scale: 1.0,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  // Veículos Destaque ("Mint" black-car & low-poly-motorcycle/blue-street-motorbike — somente manifesto local sem URL inventada; fallback ativo)
  {
    id: 'carro_destaque',
    label: 'Carro Destaque (Slot Mint GLB)',
    kitCategory: 'veiculos',
    path: '/assets/models/veiculos/carro_destaque.glb',
    priority: 'low',
    scale: 1.0,
    groundOffsetY: 0.04,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  {
    id: 'moto_destaque',
    label: 'Moto Destaque (Slot Mint GLB)',
    kitCategory: 'veiculos',
    path: '/assets/models/veiculos/moto_destaque.glb',
    priority: 'low',
    scale: 1.0,
    groundOffsetY: 0.02,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },

  // === CC0 Quaternius Rigged Animated People (8 GLBs locais em public/assets/models/personagens/) ===
  quaterniusCharEntry('char_casual_male', 'Casual_Male', 'Pedestre Casual Masculino (CC0)', 0.525, 'high'),
  quaterniusCharEntry('char_casual_female', 'Casual_Female', 'Pedestre Casual Feminino (CC0)', 0.52, 'high'),
  quaterniusCharEntry('char_casual2_male', 'Casual2_Male', 'Pedestre Urbano Masculino (CC0)', 0.545, 'normal'),
  quaterniusCharEntry('char_casual2_female', 'Casual2_Female', 'Pedestre Urbana Feminina (CC0)', 0.515, 'normal'),
  quaterniusCharEntry('char_casual3_male', 'Casual3_Male', 'Pedestre Esportivo Masculino (CC0)', 0.555, 'normal'),
  quaterniusCharEntry('char_worker_male', 'Worker_Male', 'Trabalhador Masculino (CC0)', 0.54, 'high'),
  quaterniusCharEntry('char_worker_female', 'Worker_Female', 'Trabalhadora Feminina (CC0)', 0.495, 'normal'),
  quaterniusCharEntry('char_oldclassy_female', 'OldClassy_Female', 'Senhora Elegante (CC0)', 0.45, 'normal'),

  // === CC0 Kit Cidade Lowpoly (56 GLBs) ===
  // Veículos (4) — High Priority
  kitEntry('kit_vei_carro', 'veiculos', 'carro', 'Carro de Tráfego (CC0)', 4.1, 'normal'),
  kitEntry('kit_vei_taxi', 'veiculos', 'taxi', 'Táxi Urbano (CC0)', 4.1, 'normal'),
  kitEntry('kit_vei_carro_eletrico', 'veiculos', 'carro_eletrico', 'Carro Compacto (CC0)', 4.1, 'normal'),
  kitEntry('kit_vei_caminhao', 'veiculos', 'caminhao', 'Caminhão de Tráfego (CC0)', 4.4, 'high'),

  // Comercial & Depósito (5) — High Priority
  kitEntry('kit_com_estacao_gas', 'comercial', 'estacao_gas', 'Depósito Distribuidora de Gás (CC0)', 2.8, 'high'),
  kitEntry('kit_com_loja_esquina', 'comercial', 'loja_esquina', 'Loja de Esquina (CC0)', 5.8, 'high'),
  kitEntry('kit_com_loja_simples', 'comercial', 'loja_simples', 'Loja Simples (CC0)', 5.8, 'high'),
  kitEntry('kit_com_mercado', 'comercial', 'mercado', 'Mercado (CC0)', 6.0, 'high'),
  kitEntry('kit_com_posto_combustivel', 'comercial', 'posto_combustivel', 'Posto de Combustível (CC0)', 6.8, 'high'),

  // Vegetação Brasileira (3)
  kitEntry('kit_veg_ipe_amarelo', 'vegetacao', 'ipe_amarelo', 'Ipê Amarelo (CC0)', 3.4, 'normal'),
  kitEntry('kit_veg_araucaria', 'vegetacao', 'araucaria', 'Araucária (CC0)', 3.5, 'normal'),
  kitEntry('kit_veg_buriti', 'vegetacao', 'buriti', 'Palmeira Buriti (CC0)', 3.2, 'normal'),

  // Mobiliário Urbano (6)
  kitEntry('kit_mob_poste_luz', 'mobiliario', 'poste_luz', 'Poste de Iluminação (CC0)', 3.2, 'normal'),
  kitEntry('kit_mob_banco_praca', 'mobiliario', 'banco_praca', 'Banco de Praça (CC0)', 2.3, 'normal'),
  kitEntry('kit_mob_ponto_onibus', 'mobiliario', 'ponto_onibus', 'Ponto de Ônibus (CC0)', 2.9, 'normal'),
  kitEntry('kit_mob_placa_pare', 'mobiliario', 'placa_pare', 'Placa PARE (CC0)', 2.7, 'normal'),
  kitEntry('kit_mob_lixeira', 'mobiliario', 'lixeira', 'Lixeira Urbana (CC0)', 2.1, 'low'),
  kitEntry('kit_mob_hidrante', 'mobiliario', 'hidrante', 'Hidrante (CC0)', 2.5, 'low'),

  // Props Brasileiros (2)
  {
    id: 'kit_prop_botijao_p13',
    label: 'Botijão P13 (CC0)',
    kitCategory: 'props',
    path: '/assets/models/props/botijao_p13.glb',
    remoteUrl: 'https://raw.githubusercontent.com/kayquer/kit-props-brasil-lowpoly/main/models/rua/botijao.glb',
    priority: 'high',
    scale: 1.88,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: true,
    receiveShadow: true,
  },
  {
    id: 'kit_prop_cone_transito',
    label: 'Cone de Trânsito (CC0)',
    kitCategory: 'props',
    path: '/assets/models/props/cone_transito.glb',
    remoteUrl: 'https://raw.githubusercontent.com/kayquer/kit-props-brasil-lowpoly/main/models/rua/cone_transito.glb',
    priority: 'normal',
    scale: 2.7,
    groundOffsetY: 0,
    rotationY: 0,
    castShadow: false,
    receiveShadow: true,
  },

  // Residencial (19) — Core houses first
  kitEntry('kit_res_casa_simples', 'residencial', 'casa_simples', 'Casa Simples (CC0)', 5.4, 'high'),
  kitEntry('kit_res_casa_simples_b', 'residencial', 'casa_simples_b', 'Casa Simples B (CC0)', 5.4, 'normal'),
  kitEntry('kit_res_casa_simples_c', 'residencial', 'casa_simples_c', 'Casa Simples C (CC0)', 5.4, 'normal'),
  kitEntry('kit_res_casa_simples_regular', 'residencial', 'casa_simples_regular', 'Casa Simples Regular (CC0)', 5.4, 'normal'),
  kitEntry('kit_res_casa_simples_precario', 'residencial', 'casa_simples_precario', 'Casa Simples Precária (CC0)', 5.4, 'normal'),
  kitEntry('kit_res_casa_economica', 'residencial', 'casa_economica', 'Casa Econômica (CC0)', 5.4, 'high'),
  kitEntry('kit_res_casa_encosta', 'residencial', 'casa_encosta', 'Casa de Encosta (CC0)', 5.4, 'normal'),
  kitEntry('kit_res_casa_media', 'residencial', 'casa_media', 'Casa Média (CC0)', 5.5, 'high'),
  kitEntry('kit_res_casa_medio_alta', 'residencial', 'casa_medio_alta', 'Casa Médio-Alta (CC0)', 5.6, 'normal'),
  kitEntry('kit_res_casa_sobrado', 'residencial', 'casa_sobrado', 'Casa Sobrado (CC0)', 5.5, 'high'),
  kitEntry('kit_res_casa_sotao', 'residencial', 'casa_sotao', 'Casa com Sótão (CC0)', 5.5, 'normal'),
  kitEntry('kit_res_casa_terraco', 'residencial', 'casa_terraco', 'Casa com Terraço (CC0)', 5.5, 'normal'),
  kitEntry('kit_res_casa_madeira_sul', 'residencial', 'casa_madeira_sul', 'Casa Madeira Sul (CC0)', 5.6, 'normal'),
  kitEntry('kit_res_casa_alto_padrao', 'residencial', 'casa_alto_padrao', 'Casa Alto Padrão (CC0)', 4.1, 'normal'),
  kitEntry('kit_res_predio_economico', 'residencial', 'predio_economico', 'Prédio Econômico (CC0)', 5.8, 'normal'),
  kitEntry('kit_res_predio_apartamentos', 'residencial', 'predio_apartamentos', 'Prédio de Apartamentos (CC0)', 6.4, 'high'),
  kitEntry('kit_res_predio_apartamentos_regular', 'residencial', 'predio_apartamentos_regular', 'Prédio Apart. Regular (CC0)', 6.4, 'normal'),
  kitEntry('kit_res_predio_apartamentos_precario', 'residencial', 'predio_apartamentos_precario', 'Prédio Apart. Precário (CC0)', 6.4, 'normal'),
  kitEntry('kit_res_predio_alto', 'residencial', 'predio_alto', 'Prédio Alto (CC0)', 7.4, 'high'),

  // Ruas & Cenário Modular (21)
  kitEntry('kit_ruas_praca', 'ruas', 'praca', 'Praça Modular (CC0)', 5.2, 'normal'),
  kitEntry('kit_ruas_estacionamento', 'ruas', 'estacionamento', 'Estacionamento (CC0)', 5.5, 'normal'),
  kitEntry('kit_ruas_ciclovia', 'ruas', 'ciclovia', 'Ciclovia (CC0)', 5.0, 'normal'),
  kitEntry('kit_ruas_avenida_canteiro', 'ruas', 'avenida_canteiro', 'Avenida com Canteiro (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_ponte_terra', 'ruas', 'ponte_terra', 'Ponte de Terra (CC0)', 4.5, 'normal'),
  kitEntry('kit_ruas_praca_pedagio', 'ruas', 'praca_pedagio', 'Praça de Pedágio (CC0)', 7.4, 'normal'),
  kitEntry('kit_ruas_trilho_reta', 'ruas', 'trilho_reta', 'Trilho Ferroviário Reto (CC0)', 5.5, 'normal'),
  kitEntry('kit_ruas_trilho_curva', 'ruas', 'trilho_curva', 'Trilho Ferroviário Curva (CC0)', 5.5, 'normal'),
  kitEntry('kit_ruas_passagem_nivel', 'ruas', 'passagem_nivel', 'Passagem de Nível (CC0)', 7.2, 'normal'),
  // Modular road pieces registered for manifest completeness without forcing over drivable continuous asphalt
  kitEntry('kit_ruas_asfalto_reta', 'ruas', 'asfalto_reta', 'Asfalto Reto (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_asfalto_curva', 'ruas', 'asfalto_curva', 'Asfalto Curva (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_asfalto_cruzamento', 'ruas', 'asfalto_cruzamento', 'Asfalto Cruzamento (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_asfalto_t', 'ruas', 'asfalto_t', 'Asfalto T (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_asfalto_faixa_pedestre', 'ruas', 'asfalto_faixa_pedestre', 'Faixa de Pedestre (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_asfalto_ponta', 'ruas', 'asfalto_ponta', 'Asfalto Ponta (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_calcada', 'ruas', 'calcada', 'Calçada Modular (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_ponte', 'ruas', 'ponte', 'Ponte Asfalto (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_rotatoria', 'ruas', 'rotatoria', 'Rotatória (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_terra_reta', 'ruas', 'terra_reta', 'Estrada de Terra Reta (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_terra_curva', 'ruas', 'terra_curva', 'Estrada de Terra Curva (CC0)', 5.0, 'low'),
  kitEntry('kit_ruas_transicao_asfalto_terra', 'ruas', 'transicao_asfalto_terra', 'Transição Asfalto/Terra (CC0)', 5.0, 'low'),
];

const MANIFEST_BY_ID = new Map<AnyAssetId, ModelAssetManifestEntry>(
  MODEL_ASSET_MANIFEST.map((e) => [e.id, e]),
);

export interface LoadedAssetRecord {
  entry: ModelAssetManifestEntry;
  source: 'glb_local' | 'glb_remote' | 'procedural';
  gltf: GLTF | null;
  clips: THREE.AnimationClip[];
}

export interface AssetStatusReport {
  loadedFromGlb: AnyAssetId[];
  loadedFromLocal: AnyAssetId[];
  loadedFromRemote: AnyAssetId[];
  usingFallback: AnyAssetId[];
  progress: number;
}

export class ModelAssetManager {
  private loader = new GLTFLoader();
  private cache = new Map<AnyAssetId, LoadedAssetRecord>();
  private inFlight = new Map<AnyAssetId, Promise<LoadedAssetRecord>>();
  private loadingPromise: Promise<AssetStatusReport> | null = null;
  private onAssetLoadedListeners: ((id: AnyAssetId, rec: LoadedAssetRecord) => void)[] = [];

  public onAssetLoaded(cb: (id: AnyAssetId, rec: LoadedAssetRecord) => void): () => void {
    this.onAssetLoadedListeners.push(cb);
    return () => {
      this.onAssetLoadedListeners = this.onAssetLoadedListeners.filter((fn) => fn !== cb);
    };
  }

  public preloadAll(
    onProgress?: (progress: number, loaded: number, total: number) => void,
    maxConcurrent = 4,
  ): Promise<AssetStatusReport> {
    if (this.loadingPromise) return this.loadingPromise;

    THREE.Cache.enabled = true;
    // Order queue: high priority first (vehicles, commercial, core houses), then normal, then low
    const rank = { high: 0, normal: 1, low: 2 };
    const queue = [...MODEL_ASSET_MANIFEST].sort(
      (a, b) => (rank[a.priority ?? 'normal'] - rank[b.priority ?? 'normal']),
    );
    const total = queue.length;
    let done = 0;
    let cursor = 0;

    this.loadingPromise = (async () => {
      const worker = async () => {
        while (cursor < queue.length) {
          const entry = queue[cursor++];
          await this.loadAsset(entry.id);
          done++;
          onProgress?.(done / total, done, total);
        }
      };

      const workers = Array.from({ length: Math.min(maxConcurrent, queue.length) }, () => worker());
      await Promise.all(workers);

      const report = this.getStatusReport();
      console.info(
        `[ModelAssetManager] GLBs ativos: ${report.loadedFromGlb.length} (local: ${report.loadedFromLocal.length}, remoto: ${report.loadedFromRemote.length}) | Fallback procedural: ${report.usingFallback.length}`,
      );
      return report;
    })();

    return this.loadingPromise;
  }

  public loadAsset(id: AnyAssetId): Promise<LoadedAssetRecord> {
    const cached = this.cache.get(id);
    if (cached) return Promise.resolve(cached);

    const existingPromise = this.inFlight.get(id);
    if (existingPromise) return existingPromise;

    const entry = MANIFEST_BY_ID.get(id);
    if (!entry) {
      return Promise.reject(new Error(`Unknown asset id: ${id}`));
    }

    const p = this.loadSingle(entry).then((rec) => {
      this.cache.set(id, rec);
      this.inFlight.delete(id);
      if (rec.source !== 'procedural') {
        this.onAssetLoadedListeners.forEach((cb) => cb(id, rec));
      }
      return rec;
    });
    this.inFlight.set(id, p);
    return p;
  }

  private async tryFetchAndParseGlb(url: string, entry: ModelAssetManifestEntry): Promise<GLTF | null> {
    try {
      const head = await fetch(url, { method: 'HEAD' });
      const contentType = (head.headers.get('content-type') || '').toLowerCase();
      if (!head.ok || contentType.includes('text/html')) {
        return null;
      }

      const gltf = await new Promise<GLTF>((resolve, reject) => {
        this.loader.load(url, resolve, undefined, reject);
      });

      gltf.scene.traverse((child) => {
        // Hide baked flat Shadow quads in vehicle GLBs so real-time + contact shadows work cleanly without z-fighting
        if (child.name === 'Shadow') {
          child.visible = false;
          return;
        }
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.castShadow = entry.castShadow;
          mesh.receiveShadow = entry.receiveShadow;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((mat) => {
            if (mat && 'envMapIntensity' in mat) {
              (mat as THREE.MeshStandardMaterial).envMapIntensity = 0.95;
            }
          });
        }
      });

      return gltf;
    } catch {
      return null;
    }
  }

  private async loadSingle(entry: ModelAssetManifestEntry): Promise<LoadedAssetRecord> {
    const localGltf = await this.tryFetchAndParseGlb(entry.path, entry);
    if (localGltf) {
      return {
        entry,
        source: 'glb_local',
        gltf: localGltf,
        clips: localGltf.animations ?? [],
      };
    }

    if (entry.remoteUrl) {
      const remoteGltf = await this.tryFetchAndParseGlb(entry.remoteUrl, entry);
      if (remoteGltf) {
        return {
          entry,
          source: 'glb_remote',
          gltf: remoteGltf,
          clips: remoteGltf.animations ?? [],
        };
      }
    }

    return { entry, source: 'procedural', gltf: null, clips: [] };
  }

  public getRecord(id: AnyAssetId): LoadedAssetRecord | undefined {
    return this.cache.get(id);
  }

  public isGlbReady(id: AnyAssetId): boolean {
    const rec = this.cache.get(id);
    return Boolean(rec && rec.source !== 'procedural' && rec.gltf);
  }

  /**
   * Instantiates a configured GLB clone + optional AnimationMixer & normalized action map.
   * Returns null if the model is currently running in procedural fallback mode.
   */
  public instantiate(
    id: AnyAssetId,
    options?: {
      scaleX?: number;
      scaleY?: number;
      scaleZ?: number;
      rotationY?: number;
      tintPaintColor?: number;
    },
  ): {
    root: THREE.Group;
    mixer: THREE.AnimationMixer | null;
    actions: Record<string, THREE.AnimationAction>;
    entry: ModelAssetManifestEntry;
    vehicleRig: VehicleGlbRig;
  } | null {
    const rec = this.cache.get(id);
    if (!rec || rec.source === 'procedural' || !rec.gltf) return null;

    const wrapper = new THREE.Group();
    const cloned =
      rec.clips.length > 0
        ? (cloneSkinned(rec.gltf.scene) as THREE.Group)
        : rec.gltf.scene.clone(true);

    const sx = rec.entry.scale * (options?.scaleX ?? 1);
    const sy = rec.entry.scale * (options?.scaleY ?? 1);
    const sz = rec.entry.scale * (options?.scaleZ ?? 1);
    cloned.scale.set(sx, sy, sz);
    cloned.position.y = rec.entry.groundOffsetY;
    cloned.rotation.y = options?.rotationY ?? rec.entry.rotationY;

    const tintHex = options?.tintPaintColor;
    const isVehicle = rec.entry.kitCategory === 'veiculos';
    let sharedHeadlightMat: THREE.MeshStandardMaterial | null = null;
    let sharedTaillightMat: THREE.MeshStandardMaterial | null = null;
    const paintedBodyCache = new Map<THREE.Material, THREE.Material>();

    const wheels: THREE.Object3D[] = [];
    const frontWheels: THREE.Object3D[] = [];
    const doorsL: THREE.Object3D[] = [];
    const doorsR: THREE.Object3D[] = [];

    const mapVehicleMaterial = (m: THREE.Material): THREE.Material => {
      if (!m) return m;
      const mName = m.name;
      if (
        typeof tintHex === 'number' &&
        (mName === 'vermelho' ||
          mName === 'telhado_azul' ||
          mName === 'lataria' ||
          mName === 'Body' ||
          mName === 'Paint')
      ) {
        const cachedPaint = paintedBodyCache.get(m);
        if (cachedPaint) return cachedPaint;
        const clonedMat = m.clone();
        if ('color' in clonedMat) {
          (clonedMat as THREE.MeshStandardMaterial).color.setHex(tintHex);
        }
        paintedBodyCache.set(m, clonedMat);
        return clonedMat;
      }

      if (isVehicle && mName === 'Headlights') {
        if (!sharedHeadlightMat) {
          const cm = m.clone() as THREE.MeshStandardMaterial;
          if (cm.map && !cm.emissiveMap) cm.emissiveMap = cm.map;
          cm.emissive = new THREE.Color(0xfff4c2);
          cm.emissiveIntensity = 0.65;
          sharedHeadlightMat = cm;
        }
        return sharedHeadlightMat;
      }

      if (isVehicle && mName === 'Taillights') {
        if (!sharedTaillightMat) {
          const cm = m.clone() as THREE.MeshStandardMaterial;
          if (cm.map && !cm.emissiveMap) cm.emissiveMap = cm.map;
          cm.emissive = new THREE.Color(0xef4444);
          cm.emissiveIntensity = 0.55;
          sharedTaillightMat = cm;
        }
        return sharedTaillightMat;
      }

      return m;
    };

    cloned.traverse((obj) => {
      if (obj.name === 'Shadow') {
        obj.visible = false;
        return;
      }

      if (isVehicle) {
        if (
          obj.name === 'Wheel_FL' ||
          obj.name === 'Wheel_FR' ||
          obj.name === 'Wheel_RL' ||
          obj.name === 'Wheel_RR'
        ) {
          wheels.push(obj);
          if (obj.name === 'Wheel_FL' || obj.name === 'Wheel_FR') {
            obj.rotation.order = 'YXZ';
            frontWheels.push(obj);
          }
        } else if (obj.name === 'Door_L' || obj.name === 'Door_RL') {
          doorsL.push(obj);
        } else if (obj.name === 'Door_R' || obj.name === 'Door_RR') {
          doorsR.push(obj);
        }
      }

      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          mesh.frustumCulled = false;
        }
        mesh.castShadow = rec.entry.castShadow;
        mesh.receiveShadow = rec.entry.receiveShadow;
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(mapVehicleMaterial);
        } else if (mesh.material) {
          mesh.material = mapVehicleMaterial(mesh.material);
        }
      }
    });

    wrapper.add(cloned);

    let mixer: THREE.AnimationMixer | null = null;
    const actions: Record<string, THREE.AnimationAction> = {};
    if (rec.clips.length > 0) {
      mixer = new THREE.AnimationMixer(cloned);
      rec.clips.forEach((clip) => {
        const key = clip.name.trim().toLowerCase();
        actions[key] = mixer!.clipAction(clip);
      });
    }

    return {
      root: wrapper,
      mixer,
      actions,
      entry: rec.entry,
      vehicleRig: {
        wheels,
        frontWheels,
        doorsL,
        doorsR,
        headlightMat: sharedHeadlightMat,
        taillightMat: sharedTaillightMat,
      },
    };
  }

  public getStatusReport(): AssetStatusReport {
    const loadedFromGlb: AnyAssetId[] = [];
    const loadedFromLocal: AnyAssetId[] = [];
    const loadedFromRemote: AnyAssetId[] = [];
    const usingFallback: AnyAssetId[] = [];
    this.cache.forEach((r) => {
      if (r.source === 'glb_local') {
        loadedFromGlb.push(r.entry.id);
        loadedFromLocal.push(r.entry.id);
      } else if (r.source === 'glb_remote') {
        loadedFromGlb.push(r.entry.id);
        loadedFromRemote.push(r.entry.id);
      } else {
        usingFallback.push(r.entry.id);
      }
    });
    return {
      loadedFromGlb,
      loadedFromLocal,
      loadedFromRemote,
      usingFallback,
      progress: MODEL_ASSET_MANIFEST.length > 0 ? this.cache.size / MODEL_ASSET_MANIFEST.length : 1,
    };
  }

  public dispose(): void {
    this.cache.forEach((rec) => {
      if (!rec.gltf) return;
      rec.gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((mat) => {
            if (!mat) return;
            Object.values(mat).forEach((val) => {
              if (val && typeof val === 'object' && 'isTexture' in val && (val as THREE.Texture).isTexture) {
                (val as THREE.Texture).dispose();
              }
            });
            mat.dispose();
          });
        }
      });
    });
    this.cache.clear();
  }
}
