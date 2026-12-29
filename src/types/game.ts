export type GameStateMode = 'TITLE_MENU' | 'PLAYING' | 'PAUSED';

export type DistrictId =
  | 'vila_nova'
  | 'centro'
  | 'morro'
  | 'rodovia'
  | 'industrial'
  | 'jardim';

export type VehicleTypeId =
  | 'moto_simples'
  | 'picape_util'
  | 'pickup_riacho'
  | 'van_cafune'
  | 'moto_carga'
  | 'fiorino'
  | 'kombi'
  | 'caminhao_pequeno'
  | 'caminhao_dist';

export type MissionType =
  | 'padrao'
  | 'urgente'
  | 'distante'
  | 'viela'
  | 'chuva'
  | 'multiplos'
  | 'vip'
  | 'restaurante'
  | 'emergencia';

export type PaymentMethod = 'dinheiro' | 'cartao';

export type WeatherType = 'ensolarado' | 'nublado' | 'chuva';

export type RandomEventType =
  | 'none'
  | 'transito_intenso'
  | 'chuva_forte'
  | 'cliente_impaciente'
  | 'pico_pedidos';

export type ActiveDeliveryPhase =
  | 'TO_DEPOT'
  | 'LOADING_ANIM'
  | 'TO_CUSTOMER'
  | 'UNLOADING_ANIM'
  | 'RINGING_ANIM'
  | 'PAYING_ANIM';

export type CameraMode =
  | 'chase_far'
  | 'chase_close'
  | 'first_person'
  | 'hood'
  | 'top_down';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'auto';

export interface GraphicsSettings {
  preset: GraphicsPreset;
  planarReflection: boolean;
  volumetricLight: boolean;
  bloom: boolean;
  motionBlur: boolean;
  shadows: boolean;
  gpuParticles: boolean;
}

export const GRAPHICS_PRESET_CONFIGS: Record<Exclude<GraphicsPreset, 'auto'>, Omit<GraphicsSettings, 'preset'>> = {
  low: {
    planarReflection: false,
    volumetricLight: false,
    bloom: false,
    motionBlur: false,
    shadows: false,
    gpuParticles: true,
  },
  medium: {
    planarReflection: true,
    volumetricLight: true,
    bloom: true,
    motionBlur: false,
    shadows: true,
    gpuParticles: true,
  },
  high: {
    planarReflection: true,
    volumetricLight: true,
    bloom: true,
    motionBlur: true,
    shadows: true,
    gpuParticles: true,
  },
};

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  preset: 'auto',
  planarReflection: true,
  volumetricLight: true,
  bloom: true,
  motionBlur: true,
  shadows: true,
  gpuParticles: true,
};

export interface CameraSettings {
  sensitivity: number; // 0.3..2.5
  invertY: boolean;
  invertX: boolean;
  autoCenter: boolean;
  distanceZoom: number; // 0.8..1.5
  showTouchRotateButtons: boolean;
}

export type PhoneAppTab = 'pedidos' | 'mapa' | 'empresa' | 'garagem' | 'recordes' | 'conquistas' | 'online';

export type RadioStationId =
  | 'bossa_samba'
  | 'sertanejo_raiz'
  | 'funk_urbano'
  | 'rock_estrada'
  | 'noticias_gas'
  | 'off';

export type RadioCategory = 'music' | 'news' | 'off';

export interface RadioStationInfo {
  id: RadioStationId;
  frequency: string;
  name: string;
  shortName: string;
  genre: string;
  category: RadioCategory;
  tracks: string[];
}

export interface GasNewsClip {
  id: string;
  tag: string;
  headline: string;
  detail: string;
}

export interface RadioStateSnapshot {
  stationId: RadioStationId;
  frequency: string;
  stationName: string;
  shortName: string;
  genre: string;
  category: RadioCategory;
  nowPlayingTitle: string;
  isNewsBreak: boolean;
  activeNewsClip: GasNewsClip | null;
  signalStrength: number;
}

export interface VehicleColorOption {
  id: string;
  name: string;
  hex: number;
  css: string;
}

export interface VehicleSpec {
  id: VehicleTypeId;
  name: string;
  subtitle: string;
  category: 'Motocicleta' | 'Utilitário' | 'Caminhão';
  price: number;
  unlockLevel: number;
  maxSpeedKmh: number;
  acceleration: number; // m/s^2
  braking: number;
  turnSpeed: number; // rad/s
  fuelConsumption: number; // % per km
  cargoCapacity: number; // max P13 cylinders
  isMoto: boolean;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  defaultColor: number;
}

export interface VehicleDamageVisualState {
  frontDentZ: number; // 0..0.22 meters pushed inward
  frontDentY: number; // vertical buckle offset
  twistAngleY: number; // lateral twist from off-center impact
  forkBendAngle: number; // motorcycle fork caster tilt
  mirrorDroopLeft: number; // left mirror sag angle
  mirrorDroopRight: number; // right mirror sag angle
  headlightBroken: boolean; // cracked / broken headlight
}

export interface OwnedVehicleState {
  typeId: VehicleTypeId;
  colorHex: number;
  engineLevel: number; // 1..3
  cargoLevel: number; // 1..3 (+1 or +2 capacity)
  fuel: number; // 0..100
  health: number; // 0..100
  x: number;
  y: number;
  z: number;
  yaw: number;
  loadedCylinders: number;
  damage?: VehicleDamageVisualState;
}

export interface DeliveryOrder {
  id: string;
  clientName: string;
  address: string;
  district: DistrictId;
  districtName: string;
  missionType: MissionType;
  missionLabel: string;
  productLabel: string;
  cylindersRequired: number;
  reward: number;
  xpReward: number;
  timeLimitSec: number;
  timeRemainingSec: number;
  paymentMethod: PaymentMethod;
  targetX: number;
  targetZ: number;
  distanceMeters: number;
  unlockLevel: number;
  isNarrowAlley?: boolean;
  crossesBridge?: boolean;
}

export interface EmployeeDriver {
  id: string;
  name: string;
  role: string;
  vehicleLabel: string;
  hireCost: number;
  dailyNetProfit: number;
  hired: boolean;
}

export interface BranchDepot {
  id: string;
  name: string;
  district: DistrictId;
  districtName: string;
  x: number;
  z: number;
  price: number;
  dailyIncome: number;
  owned: boolean;
}

export interface CompanyState {
  depotLevel: number; // 1..4
  stockFull: number;
  stockEmpty: number;
  maxStock: number;
  employees: EmployeeDriver[];
  branches: BranchDepot[];
  totalDeliveriesCompleted: number;
  totalRevenue: number;
  lastCycleProfit: number;
}

export interface ProgressionLevel {
  level: number;
  title: string;
  minXp: number;
  rewardMultiplier: number;
  unlockedDistricts: DistrictId[];
  perkDescription: string;
}

export interface WorldPOI {
  id: string;
  type: 'depot' | 'branch' | 'gas_station' | 'workshop' | 'wholesale' | 'speed_camera';
  name: string;
  district: DistrictId;
  x: number;
  z: number;
  radius: number;
}

export interface InteractionPrompt {
  id: string;
  label: string;
  sublabel?: string;
  actionType:
    | 'enter_vehicle'
    | 'exit_vehicle'
    | 'load_cylinder'
    | 'deliver_cylinder'
    | 'refuel'
    | 'repair'
    | 'wholesale_buy';
  cost?: number;
  vehicleId?: VehicleTypeId;
}

export interface NotificationToast {
  id: number;
  title: string;
  detail: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
}

export interface RouteRecord {
  routeId: string;
  routeName: string;
  fromDistrict: string;
  toDistrict: string;
  targetTimeSec: number;
  goldTimeSec: number;
  silverTimeSec: number;
  bronzeTimeSec: number;
  bestTimeSec: number | null;
  bestTimeDate?: number;
  bestVehicleId?: VehicleTypeId;
  bestVehicleName?: string;
  bestSpeedKmh: number;
  bestEarnings: number;
  totalRuns: number;
  medal: 'gold' | 'silver' | 'bronze' | null;
}

export interface DeliveryRunLog {
  id: string;
  timestamp: number;
  routeName: string;
  routeId: string;
  clientName: string;
  districtName: string;
  timeSec: number;
  distanceMeters: number;
  averageSpeedKmh: number;
  totalPay: number;
  tip: number;
  stars: number;
  vehicleName: string;
  vehicleId: VehicleTypeId;
  isNewRecord: boolean;
}

export interface LeaderboardStats {
  routes: Record<string, RouteRecord>;
  recentRuns: DeliveryRunLog[];
  totalEarningsAllTime: number;
  fastestOverallTimeSec: number | null;
  highestSinglePayout: number;
  totalGoldMedals: number;
  totalSilverMedals: number;
  totalBronzeMedals: number;
}

export const INITIAL_ROUTES: Record<string, RouteRecord> = {
  route_centro_morro: {
    routeId: 'route_centro_morro',
    routeName: 'Subida do Morro da Esperança',
    fromDistrict: 'Centro',
    toDistrict: 'Morro da Esperança',
    targetTimeSec: 85,
    goldTimeSec: 58,
    silverTimeSec: 72,
    bronzeTimeSec: 90,
    bestTimeSec: null,
    bestSpeedKmh: 0,
    bestEarnings: 0,
    totalRuns: 0,
    medal: null,
  },
  route_centro_industrial: {
    routeId: 'route_centro_industrial',
    routeName: 'Reta da Zona Industrial',
    fromDistrict: 'Centro',
    toDistrict: 'Distrito Industrial',
    targetTimeSec: 95,
    goldTimeSec: 64,
    silverTimeSec: 80,
    bronzeTimeSec: 100,
    bestTimeSec: null,
    bestSpeedKmh: 0,
    bestEarnings: 0,
    totalRuns: 0,
    medal: null,
  },
  route_centro_jardim: {
    routeId: 'route_centro_jardim',
    routeName: 'Circuito Jardim América',
    fromDistrict: 'Centro',
    toDistrict: 'Jardim América',
    targetTimeSec: 75,
    goldTimeSec: 50,
    silverTimeSec: 65,
    bronzeTimeSec: 85,
    bestTimeSec: null,
    bestSpeedKmh: 0,
    bestEarnings: 0,
    totalRuns: 0,
    medal: null,
  },
  route_centro_vila: {
    routeId: 'route_centro_vila',
    routeName: 'Travessia da Vila Nova',
    fromDistrict: 'Centro',
    toDistrict: 'Vila Nova',
    targetTimeSec: 70,
    goldTimeSec: 46,
    silverTimeSec: 60,
    bronzeTimeSec: 80,
    bestTimeSec: null,
    bestSpeedKmh: 0,
    bestEarnings: 0,
    totalRuns: 0,
    medal: null,
  },
  route_centro_rodovia: {
    routeId: 'route_centro_rodovia',
    routeName: 'Tiro Curto da Rodovia BR',
    fromDistrict: 'Centro',
    toDistrict: 'Rodovia & Posto',
    targetTimeSec: 90,
    goldTimeSec: 60,
    silverTimeSec: 75,
    bronzeTimeSec: 95,
    bestTimeSec: null,
    bestSpeedKmh: 0,
    bestEarnings: 0,
    totalRuns: 0,
    medal: null,
  },
  route_express_geral: {
    routeId: 'route_express_geral',
    routeName: 'Plantão Expresso ChamaGás',
    fromDistrict: 'Depósito Central',
    toDistrict: 'Geral Urbano',
    targetTimeSec: 80,
    goldTimeSec: 52,
    silverTimeSec: 68,
    bronzeTimeSec: 88,
    bestTimeSec: null,
    bestSpeedKmh: 0,
    bestEarnings: 0,
    totalRuns: 0,
    medal: null,
  },
};

export type AchievementCategory = 'entregas' | 'mecanica' | 'carreira' | 'desafios';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  iconName: string;
  rewardCash: number;
  rewardXp: number;
  rewardTitle?: string;
  currentProgress: number;
  targetProgress: number;
  progressUnit?: string;
  unlocked: boolean;
  unlockedAt?: number;
  claimed: boolean;
}

export interface AchievementState {
  achievements: Record<string, Achievement>;
  totalUnlocked: number;
  totalClaimed: number;
  unclaimedCount: number;
}

export const INITIAL_ACHIEVEMENTS: Record<string, Achievement> = {
  first_delivery: {
    id: 'first_delivery',
    title: 'Primeiro Botijão',
    description: 'Complete sua primeira entrega de gás com sucesso pela cidade.',
    category: 'entregas',
    iconName: 'Package',
    rewardCash: 150,
    rewardXp: 50,
    currentProgress: 0,
    targetProgress: 1,
    progressUnit: 'entrega',
    unlocked: false,
    claimed: false,
  },
  ten_deliveries: {
    id: 'ten_deliveries',
    title: 'Entregador de Confiança',
    description: 'Complete 10 entregas de botijões pela cidade.',
    category: 'entregas',
    iconName: 'Truck',
    rewardCash: 450,
    rewardXp: 180,
    currentProgress: 0,
    targetProgress: 10,
    progressUnit: 'entregas',
    unlocked: false,
    claimed: false,
  },
  hundred_deliveries: {
    id: 'hundred_deliveries',
    title: '100ª Entrega — Lenda do Gás',
    description: 'Alcance o marco supremo de 100 entregas de botijão P13 concluídas!',
    category: 'entregas',
    iconName: 'Crown',
    rewardCash: 3000,
    rewardXp: 1200,
    rewardTitle: 'Lenda do Asfalto',
    currentProgress: 0,
    targetProgress: 100,
    progressUnit: 'entregas',
    unlocked: false,
    claimed: false,
  },
  first_upgrade: {
    id: 'first_upgrade',
    title: 'Tunando o Tanque',
    description: 'Instale sua primeira melhoria de motor ou suporte de carga na oficina.',
    category: 'mecanica',
    iconName: 'Wrench',
    rewardCash: 250,
    rewardXp: 100,
    currentProgress: 0,
    targetProgress: 1,
    progressUnit: 'melhoria',
    unlocked: false,
    claimed: false,
  },
  master_mechanic: {
    id: 'master_mechanic',
    title: 'Mecânico Mestre',
    description: 'Instale 6 melhorias de motor ou de capacidade de carga nos veículos da frota.',
    category: 'mecanica',
    iconName: 'Settings',
    rewardCash: 1500,
    rewardXp: 500,
    rewardTitle: 'Engenheiro da Garagem',
    currentProgress: 0,
    targetProgress: 6,
    progressUnit: 'melhorias',
    unlocked: false,
    claimed: false,
  },
  fleet_owner: {
    id: 'fleet_owner',
    title: 'Dono de Frota',
    description: 'Compre e possua pelo menos 3 veículos diferentes ao mesmo tempo.',
    category: 'carreira',
    iconName: 'Car',
    rewardCash: 1200,
    rewardXp: 450,
    currentProgress: 1,
    targetProgress: 3,
    progressUnit: 'veículos',
    unlocked: false,
    claimed: false,
  },
  rain_driver: {
    id: 'rain_driver',
    title: 'Rei da Chuva',
    description: 'Complete 5 entregas de botijões sob chuva com o asfalto molhado.',
    category: 'desafios',
    iconName: 'CloudRain',
    rewardCash: 600,
    rewardXp: 250,
    currentProgress: 0,
    targetProgress: 5,
    progressUnit: 'entregas',
    unlocked: false,
    claimed: false,
  },
  morro_climber: {
    id: 'morro_climber',
    title: 'Subida Sem Medo',
    description: 'Entregue 6 botijões nos becos e ladeiras íngremes do Morro da Esperança.',
    category: 'desafios',
    iconName: 'Flame',
    rewardCash: 800,
    rewardXp: 320,
    currentProgress: 0,
    targetProgress: 6,
    progressUnit: 'entregas',
    unlocked: false,
    claimed: false,
  },
  first_employee: {
    id: 'first_employee',
    title: 'Patrão Exemplar',
    description: 'Contrate seu primeiro entregador registrado na aba Empresa.',
    category: 'carreira',
    iconName: 'Users',
    rewardCash: 500,
    rewardXp: 200,
    currentProgress: 0,
    targetProgress: 1,
    progressUnit: 'contratação',
    unlocked: false,
    claimed: false,
  },
  speed_demon: {
    id: 'speed_demon',
    title: 'Foguete da BR',
    description: 'Alcance 80 km/h pilotando na reta principal da Rodovia.',
    category: 'desafios',
    iconName: 'Zap',
    rewardCash: 500,
    rewardXp: 180,
    currentProgress: 0,
    targetProgress: 80,
    progressUnit: 'km/h',
    unlocked: false,
    claimed: false,
  },
  gold_collector: {
    id: 'gold_collector',
    title: 'Piloto Dourado',
    description: 'Conquiste pelo menos 3 medalhas de ouro nas rotas do placar de líderes.',
    category: 'desafios',
    iconName: 'Trophy',
    rewardCash: 2000,
    rewardXp: 700,
    currentProgress: 0,
    targetProgress: 3,
    progressUnit: 'medalhas',
    unlocked: false,
    claimed: false,
  },
  depot_upgrade: {
    id: 'depot_upgrade',
    title: 'Depósito Modelo',
    description: 'Expanda o galpão central para o Nível 2 ou superior.',
    category: 'carreira',
    iconName: 'Building2',
    rewardCash: 750,
    rewardXp: 300,
    currentProgress: 1,
    targetProgress: 2,
    progressUnit: 'nível',
    unlocked: false,
    claimed: false,
  },
};

export interface HudSnapshot {
  mode: GameStateMode;
  money: number;
  xp: number;
  level: number;
  levelTitle: string;
  nextLevelXp: number | null;
  currentDistrict: DistrictId;
  currentDistrictName: string;
  currentStreetName: string;
  realCityActive?: boolean;
  realCityStatus?: 'loading' | 'real' | 'fallback';
  realCityProgress?: { pct: number; label: string } | null;
  autopilotActive?: boolean;
  routeWaypoints?: { x: number; z: number }[];
  mapRoads?: {
    x1: number;
    z1: number;
    x2: number;
    z2: number;
    width: number;
    isBridge?: boolean;
    surface?: string;
  }[];
  mapDepotPos?: { x: number; z: number } | null;
  mapPois?: { type: string; name?: string; x: number; z: number }[];
  mapAreas?: { kind: string; name: string; pts: [number, number][] }[];
  debugInfo?: {
    fps: number;
    drawCalls: number;
    triangles: number;
    buildingsLoaded: number;
    buildingsRemoved: number;
    buildingsNearCorridor: number;
    spawnNearestBldgDist: number;
    roadSegments: number;
    treesCount: number;
    relocatedProps: number;
    visibleChunks: number;
    totalChunks: number;
    gameTime: string;
    elevationMeters?: number;
    distRiverMeters?: number;
    bridgesCount?: number;
    elevationSource?: string;
    qualityMode?: 'Alta' | 'Média' | 'Econômica';
    chunkRadiusMeters?: number;
  };
  inVehicle: boolean;
  activeVehicleId: VehicleTypeId;
  activeVehicleName: string;
  speedKmh: number;
  fuel: number;
  health: number;
  loadedCylinders: number;
  maxCargoCapacity: number;
  carryingOnFoot: boolean;
  gameTimeMinutes: number; // 0..1440
  dayCount: number;
  weather: WeatherType;
  activeEvent: RandomEventType;
  activeEventLabel: string;
  smogFactor: number;
  activeOrder: DeliveryOrder | null;
  deliveryPhase: ActiveDeliveryPhase | null;
  deliveryDistanceMeters: number;
  activeDeliveryElapsedSec: number;
  activeRouteRecord: RouteRecord | null;
  availableOrders: DeliveryOrder[];
  interactionPrompt: InteractionPrompt | null;
  customWaypoint: { x: number; z: number; label: string } | null;
  cameraMode: CameraMode;
  cameraSettings: CameraSettings;
  graphicsSettings: GraphicsSettings;
  fpsEstimate: number;
  muted: boolean;
  musicEnabled: boolean;
  radio: RadioStateSnapshot;
  company: CompanyState;
  ownedVehicles: Record<VehicleTypeId, OwnedVehicleState>;
  playerPos: { x: number; z: number; yaw: number };
  trafficDots: { x: number; z: number }[];
  parkedVehicles: {
    typeId: VehicleTypeId;
    x: number;
    z: number;
    yaw: number;
    name: string;
    isMoto: boolean;
    streetName: string;
  }[];
  lastDeliverySummary: {
    clientName: string;
    basePay: number;
    tip: number;
    stars: number;
    paymentMethod: PaymentMethod;
    xpEarned: number;
  } | null;
  leaderboard: LeaderboardStats;
  achievementState: AchievementState;
  remotePlayerDots?: {
    id: string;
    name: string;
    x: number;
    z: number;
    yaw: number;
    colorHex: number;
    isBot: boolean;
  }[];
  multiplayerActive?: boolean;
  multiplayerMode?: 'cooperativo' | 'competitivo';
  multiplayerOrdersMeta?: Record<
    string,
    {
      status: 'available' | 'accepted' | 'collected' | 'delivered' | 'expired';
      acceptedById: string | null;
      acceptedByName: string | null;
    }
  >;
}

export const VEHICLE_COLORS: VehicleColorOption[] = [
  { id: 'preto', name: 'Preto Metálico Ônix', hex: 0x111315, css: '#111315' },
  { id: 'vermelho', name: 'Vermelho Brasil', hex: 0xd92b2b, css: '#d92b2b' },
  { id: 'azul', name: 'Azul Chama', hex: 0x1d6fe8, css: '#1d6fe8' },
  { id: 'amarelo', name: 'Amarelo Gás', hex: 0xeab308, css: '#eab308' },
  { id: 'verde', name: 'Verde Bandeira', hex: 0x16a34a, css: '#16a34a' },
  { id: 'branco', name: 'Branco Ártico', hex: 0xf1f5f9, css: '#f1f5f9' },
];

export const VEHICLE_SPECS: Record<VehicleTypeId, VehicleSpec> = {
  moto_simples: {
    id: 'moto_simples',
    name: 'Moto Urbana 125 Carga',
    subtitle: 'Suporte duplo para botijões P13 · Ágil e econômica',
    category: 'Motocicleta',
    price: 0,
    unlockLevel: 1,
    maxSpeedKmh: 76,
    acceleration: 14.5,
    braking: 22,
    turnSpeed: 2.75,
    fuelConsumption: 2.4,
    cargoCapacity: 2,
    isMoto: true,
    length: 2.05,
    width: 0.78,
    height: 1.15,
    wheelRadius: 0.32,
    defaultColor: 0x111315,
  },
  picape_util: {
    id: 'picape_util',
    name: 'Picape Sol 1.8 Carga',
    subtitle: 'Caçamba aberta com grade · 10 botijões P13 · Na garagem do depósito',
    category: 'Utilitário',
    price: 0,
    unlockLevel: 1,
    maxSpeedKmh: 98,
    acceleration: 12.6,
    braking: 20,
    turnSpeed: 2.08,
    fuelConsumption: 4.8,
    cargoCapacity: 10,
    isMoto: false,
    length: 4.88,
    width: 1.82,
    height: 1.77,
    wheelRadius: 0.34,
    defaultColor: 0xea580c,
  },
  pickup_riacho: {
    id: 'pickup_riacho',
    name: 'Picape Riacho 4x4',
    subtitle: 'Caçamba reforçada para 12 botijões · Estacionada no pátio do depósito',
    category: 'Utilitário',
    price: 0,
    unlockLevel: 1,
    maxSpeedKmh: 108,
    acceleration: 13.4,
    braking: 21,
    turnSpeed: 2.12,
    fuelConsumption: 5.1,
    cargoCapacity: 12,
    isMoto: false,
    length: 4.92,
    width: 1.82,
    height: 1.78,
    wheelRadius: 0.34,
    defaultColor: 0x0284c7,
  },
  van_cafune: {
    id: 'van_cafune',
    name: 'Van Cafuné Furgão',
    subtitle: 'Furgão fechado para 16 botijões · Proteção contra chuva no pátio',
    category: 'Utilitário',
    price: 0,
    unlockLevel: 1,
    maxSpeedKmh: 102,
    acceleration: 12.2,
    braking: 19.5,
    turnSpeed: 2.0,
    fuelConsumption: 5.6,
    cargoCapacity: 16,
    isMoto: false,
    length: 4.95,
    width: 1.86,
    height: 2.26,
    wheelRadius: 0.35,
    defaultColor: 0xf8fafc,
  },
  moto_carga: {
    id: 'moto_carga',
    name: 'Moto Titan 160 Pro Gás',
    subtitle: 'Bagageiro reforçado para botijões · Potência e estabilidade',
    category: 'Motocicleta',
    price: 2600,
    unlockLevel: 1,
    maxSpeedKmh: 92,
    acceleration: 17.5,
    braking: 25,
    turnSpeed: 2.65,
    fuelConsumption: 2.9,
    cargoCapacity: 4,
    isMoto: true,
    length: 2.15,
    width: 0.86,
    height: 1.2,
    wheelRadius: 0.34,
    defaultColor: 0x111315,
  },
  fiorino: {
    id: 'fiorino',
    name: 'Fiorino Furgão 1.4',
    subtitle: 'Proteção contra chuva e 8 botijões',
    category: 'Utilitário',
    price: 7800,
    unlockLevel: 2,
    maxSpeedKmh: 106,
    acceleration: 13.5,
    braking: 21,
    turnSpeed: 2.15,
    fuelConsumption: 5.5,
    cargoCapacity: 8,
    isMoto: false,
    length: 4.1,
    width: 1.72,
    height: 1.9,
    wheelRadius: 0.34,
    defaultColor: 0xf1f5f9,
  },
  kombi: {
    id: 'kombi',
    name: 'Kombi Clássica Gás',
    subtitle: 'Ícone das ruas brasileiras · 12 botijões',
    category: 'Utilitário',
    price: 13500,
    unlockLevel: 2,
    maxSpeedKmh: 96,
    acceleration: 11.8,
    braking: 19,
    turnSpeed: 2.0,
    fuelConsumption: 6.8,
    cargoCapacity: 12,
    isMoto: false,
    length: 4.45,
    width: 1.82,
    height: 2.08,
    wheelRadius: 0.36,
    defaultColor: 0xeab308,
  },
  caminhao_pequeno: {
    id: 'caminhao_pequeno',
    name: 'Caminhão VUC 3/4 Gaiola',
    subtitle: 'Carroceria gradeada para 24 botijões',
    category: 'Caminhão',
    price: 26000,
    unlockLevel: 3,
    maxSpeedKmh: 90,
    acceleration: 9.8,
    braking: 17,
    turnSpeed: 1.72,
    fuelConsumption: 9.2,
    cargoCapacity: 24,
    isMoto: false,
    length: 5.6,
    width: 2.15,
    height: 2.55,
    wheelRadius: 0.44,
    defaultColor: 0xd92b2b,
  },
  caminhao_dist: {
    id: 'caminhao_dist',
    name: 'Truck Distribuidor 1620',
    subtitle: 'Frota pesada · 45 botijões por viagem',
    category: 'Caminhão',
    price: 52000,
    unlockLevel: 4,
    maxSpeedKmh: 86,
    acceleration: 8.5,
    braking: 15.5,
    turnSpeed: 1.5,
    fuelConsumption: 12.5,
    cargoCapacity: 45,
    isMoto: false,
    length: 7.2,
    width: 2.42,
    height: 2.95,
    wheelRadius: 0.5,
    defaultColor: 0x1d6fe8,
  },
};

export const PROGRESSION_LEVELS: ProgressionLevel[] = [
  {
    level: 1,
    title: 'Entregador Iniciante',
    minXp: 0,
    rewardMultiplier: 1.0,
    unlockedDistricts: ['vila_nova', 'centro'],
    perkDescription: 'Acesso a Vila Nova, Centro Comercial e Motocicletas de entrega.',
  },
  {
    level: 2,
    title: 'Entregador Profissional',
    minXp: 240,
    rewardMultiplier: 1.15,
    unlockedDistricts: ['vila_nova', 'centro', 'morro'],
    perkDescription: 'Desbloqueia Morro da Esperança, Fiorino, Kombi e bônus de chuva.',
  },
  {
    level: 3,
    title: 'Dono de Pequeno Depósito',
    minXp: 650,
    rewardMultiplier: 1.3,
    unlockedDistricts: ['vila_nova', 'centro', 'morro', 'rodovia', 'industrial'],
    perkDescription: 'Desbloqueia Distrito Industrial, Caminhão VUC e contratação de motoristas.',
  },
  {
    level: 4,
    title: 'Empresário de Distribuição',
    minXp: 1400,
    rewardMultiplier: 1.5,
    unlockedDistricts: ['vila_nova', 'centro', 'morro', 'rodovia', 'industrial', 'jardim'],
    perkDescription: 'Desbloqueia Jardim Imperial (VIP), Truck 1620 e filiais regionais.',
  },
  {
    level: 5,
    title: 'Magnata do Gás',
    minXp: 2800,
    rewardMultiplier: 1.75,
    unlockedDistricts: ['vila_nova', 'centro', 'morro', 'rodovia', 'industrial', 'jardim'],
    perkDescription: 'Contratos de emergência, lucro máximo da distribuidora e frota completa.',
  },
];

export const DISTRICT_NAMES: Record<DistrictId, string> = {
  vila_nova: 'Vila Nova',
  centro: 'Centro Comercial',
  morro: 'Morro da Esperança',
  rodovia: 'Rodovia BR-116',
  industrial: 'Distrito Industrial',
  jardim: 'Jardim Imperial',
};

export const DEPOT_UPGRADE_TIERS = [
  { level: 1, name: 'Depósito Pequeno', maxStock: 10, upgradeCost: 0 },
  { level: 2, name: 'Depósito Médio', maxStock: 28, upgradeCost: 1800 },
  { level: 3, name: 'Depósito Grande', maxStock: 65, upgradeCost: 5500 },
  { level: 4, name: 'Mega Centro Logístico', maxStock: 150, upgradeCost: 14000 },
];

export const INITIAL_EMPLOYEES: EmployeeDriver[] = [
  {
    id: 'emp_lucas',
    name: 'Lucas Silva',
    role: 'Motoboy de Bairro',
    vehicleLabel: 'CG 125 Carga',
    hireCost: 950,
    dailyNetProfit: 180,
    hired: false,
  },
  {
    id: 'emp_carla',
    name: 'Carla Mendes',
    role: 'Entregadora Express',
    vehicleLabel: 'Titan 160 Pro',
    hireCost: 1650,
    dailyNetProfit: 310,
    hired: false,
  },
  {
    id: 'emp_rafael',
    name: 'Rafael Costa',
    role: 'Motorista Utilitário',
    vehicleLabel: 'Fiorino Furgão',
    hireCost: 3400,
    dailyNetProfit: 580,
    hired: false,
  },
  {
    id: 'emp_marcos',
    name: 'Marcos Oliveira',
    role: 'Motorista de Rota',
    vehicleLabel: 'Kombi Gás',
    hireCost: 5200,
    dailyNetProfit: 860,
    hired: false,
  },
  {
    id: 'emp_thiago',
    name: 'Thiago Ferreira',
    role: 'Condutor Pesado',
    vehicleLabel: 'Caminhão VUC',
    hireCost: 9500,
    dailyNetProfit: 1450,
    hired: false,
  },
];

export const INITIAL_BRANCHES: BranchDepot[] = [
  {
    id: 'branch_centro',
    name: 'Filial Centro Comercial',
    district: 'centro',
    districtName: 'Centro Comercial',
    x: 72,
    z: -32,
    price: 4200,
    dailyIncome: 420,
    owned: false,
  },
  {
    id: 'branch_morro',
    name: 'Ponto Morro da Esperança',
    district: 'morro',
    districtName: 'Morro da Esperança',
    x: -176,
    z: -110,
    price: 6800,
    dailyIncome: 690,
    owned: false,
  },
  {
    id: 'branch_industrial',
    name: 'Hub Distrito Industrial',
    district: 'industrial',
    districtName: 'Distrito Industrial',
    x: 112,
    z: 190,
    price: 12500,
    dailyIncome: 1280,
    owned: false,
  },
];

export type TestAgentId =
  | 'collision_agent'
  | 'delivery_agent'
  | 'ergonomics_agent'
  | 'map_inspector_agent'
  | 'save_guardian_agent';

export interface TestStepResult {
  name: string;
  passed: boolean;
  message: string;
  durationMs: number;
  metric?: string;
}

export interface AgentReport {
  agentId: TestAgentId;
  agentNumber: number; // 1..5
  name: string;
  title: string;
  description: string;
  icon: string;
  status: 'idle' | 'running' | 'passed' | 'warning' | 'failed';
  score: number; // 0..100
  summary: string;
  steps: TestStepResult[];
  lastRunTimestamp: number | null;
}

export interface ChangelogItem {
  version: string;
  date: string;
  title: string;
  badge: string;
  items: string[];
}

export const GAME_CHANGELOG: ChangelogItem[] = [
  {
    version: 'v1.5',
    date: '09/11/2026',
    title: '5 Agentes QA de Teste & Câmera Livre 360°',
    badge: 'Nova Versão',
    items: [
      'Agente 1: Testes automatizados de colisão, física de impacto, cálculo de dano e deformação de malha.',
      'Agente 2: Testes completos de entregas (ciclo pedido, carregamento P13, entrega, pagamento, gorjeta e XP).',
      'Agente 3: Testes de ergonomia (giro 360° livre, sensibilidade, modos de câmera, botões touch e latência).',
      'Agente 4: Varredura de mapa 3D (limites, malha de elevação, calçadas, faixas, névoa e pedestres IA).',
      'Agente 5: Guardião de Salvamento & Backup (auto-save com integridade, export/import JSON e histórico).',
      'Câmera Livre 360° sem travar e botões rápidos na tela: ⟲ (45° esq), 👁️ Trás (180°), ⟳ (45° dir), 🎯 Cent.',
    ],
  },
  {
    version: 'v1.4',
    date: '08/11/2026',
    title: 'Moto Honda CG 125 Carga Realista com Botijões Duplos',
    badge: 'Veículo & Personagem',
    items: [
      'Nova modelagem 3D fiel da CG 125 com suporte de ferro para carga traseira e lateral.',
      'Dois botijões de gás P13 azuis brasileiros estilizados com marcas e anéis de segurança.',
      'Piloto estilizado com jaqueta, calça jeans e capacete integral fechado.',
      'Pose anatômica do piloto montado na moto segurando o guidão e inclinando nas curvas.',
    ],
  },
  {
    version: 'v1.3',
    date: '08/11/2026',
    title: 'Filtro de Smog & Névoa Industrial Urbana',
    badge: 'Ambiente & Atmosfera',
    items: [
      'Névoa industrial dinâmica renderizada automaticamente no Distrito Industrial e postos de combustível.',
      'Transição suave de atmosfera e iluminação conforme o jogador entra e sai das áreas de armazéns.',
    ],
  },
  {
    version: 'v1.2',
    date: '07/11/2026',
    title: 'Sistema de IA de Pedestres Urbanos',
    badge: 'Vida Urbana & NPCs',
    items: [
      'Pedestres autônomos caminhando pelas calçadas de Vila Nova e Centro Comercial.',
      'Travessia dinâmica em faixas de pedestres e esquinas.',
      'Reação de susto e aceleração do passo quando o jogador buzina perto.',
    ],
  },
  {
    version: 'v1.1',
    date: '07/11/2026',
    title: 'Sistemas de Partículas Imersivos',
    badge: 'Efeitos Visuais',
    items: [
      'Fumaça volumétrica saindo do cano de escapamento da moto e carros ao acelerar.',
      'Poeira levantada pelas rodas ao trafegar em estradas de terra e canteiros.',
      'Gotas de respingo de chuva colidindo e espirrando no asfalto molhado.',
    ],
  },
  {
    version: 'v1.0',
    date: '06/11/2026',
    title: 'Sistema de Danos Físicos & Deformação de Lataria',
    badge: 'Física & Veículos',
    items: [
      'Deformação procedural da lataria (amassados frontais, torção lateral do chassi).',
      'Garfo dianteiro da moto entortado em colisões fortes.',
      'Espelhos retrovisores caídos e faróis trincados/quebrados.',
      'Faíscas douradas e lascas de tinta ejetadas no ponto de impacto.',
    ],
  },
];
