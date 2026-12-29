import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createCinematicEnvironment, EnvironmentRegime } from './CinematicCityFeatures';
import {
  ActiveDeliveryPhase,
  CameraMode,
  CameraSettings,
  CompanyState,
  DEFAULT_GRAPHICS_SETTINGS,
  DeliveryOrder,
  DistrictId,
  GameStateMode,
  GasNewsClip,
  GRAPHICS_PRESET_CONFIGS,
  GraphicsPreset,
  GraphicsSettings,
  HudSnapshot,
  INITIAL_BRANCHES,
  INITIAL_EMPLOYEES,
  InteractionPrompt,
  MissionType,
  NotificationToast,
  OwnedVehicleState,
  PaymentMethod,
  PROGRESSION_LEVELS,
  RadioStationId,
  RadioStateSnapshot,
  RandomEventType,
  DEPOT_UPGRADE_TIERS,
  VEHICLE_SPECS,
  VehicleTypeId,
  WeatherType,
  DISTRICT_NAMES,
  INITIAL_ROUTES,
  LeaderboardStats,
  RouteRecord,
  Achievement,
  AchievementState,
  INITIAL_ACHIEVEMENTS,
} from '../types/game';
import { AudioEngine } from './AudioEngine';
import {
  buildContextualGasNewsClip,
  GAS_MARKET_NEWS_CLIPS,
  getStationInfo,
  RADIO_STATIONS,
} from './RadioCatalog';
import {
  applyVehicleDamageState,
  ArticulatedCharacter,
  createCustomerNpc,
  createPedestrianMesh,
  createPlayerCharacter,
  createTrafficVehicleMesh,
  createVehicleMesh,
  TrafficGlbId,
  TrafficVehicleVariant,
  VehicleInstance,
} from './Models';
import { createProceduralTextures, ProceduralTextureSet } from './ProceduralTextures';
import { BuiltWorld, buildOpenWorld, BuildingCollider, CircleCollider } from './WorldBuilder';
import {
  CUSTOMER_HOUSES,
  DEPOT_GARAGE_X,
  DEPOT_GARAGE_YAW,
  DEPOT_GARAGE_Z,
  DEPOT_SPAWN_X,
  DEPOT_SPAWN_YAW,
  DEPOT_SPAWN_Z,
  getDistrictAt,
  getSmogFactorAt,
  getStreetNameAt,
  getSurfaceAt,
  groundHeightAt,
  groundNormalAt,
  isValidCitySpawn,
  ROAD_SEGMENTS,
  SPEED_BUMPS,
  WORLD_HALF_SIZE,
  WORLD_POIS,
} from './WorldLayout';
import { isInRiverChannel } from './ProceduralCityGenerator';
import { CityNavigationGraph, StuckAgentTracker } from './NavigationGraph';
import { TestAgentsEngine } from './TestAgentsEngine';
import {
  AnyAssetId,
  AssetStatusReport,
  ModelAssetManager,
  PERSONAGEM_ASSET_IDS,
  PersonagemAssetId,
} from './ModelAssetManager';
import { RemotePlayersRenderer } from './RemotePlayersRenderer';
import { MultiplayerManager, MultiplayerManagerState } from '../multiplayer/MultiplayerManager';
import { RoomSnapshot } from '../types/multiplayer';

const SAVE_STORAGE_KEY = 'gas_delivery_sim_save_v1';
const DEPOT_PICKUP_RIACHO_X = -103.5;
const DEPOT_PICKUP_RIACHO_Z = 65.5;
const DEPOT_PICKUP_RIACHO_YAW = -Math.PI / 2;
const DEPOT_VAN_CAFUNE_X = -103.5;
const DEPOT_VAN_CAFUNE_Z = 74.0;
const DEPOT_VAN_CAFUNE_YAW = -Math.PI / 2;

// Pre-allocated math helpers (Zero GC in render loop)
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _slopeQuat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();
const _finalQuat = new THREE.Quaternion();
const _normalOut = { x: 0, y: 1, z: 0 };
const _sunDir = new THREE.Vector3(0.4, 0.7, 0.5).normalize();
const _skyZenithCol = new THREE.Color(0x1b4d89);
const _skyHorizonCol = new THREE.Color(0x9bc7f0);
const _sunDayCol = new THREE.Color(0xfff1d6);
const _sunSunsetCol = new THREE.Color(0xff9442);
const _sunNightCol = new THREE.Color(0x93b5e1);
const _hemiDaySkyCol = new THREE.Color(0xcce8ff);
const _hemiNightSkyCol = new THREE.Color(0x3a5278);
const _hemiDayGroundCol = new THREE.Color(0x7c8276);
const _hemiNightGroundCol = new THREE.Color(0x334155);

// 6. COLOR GRADING — Filmic S-curve contrast, warm highlights / cool shadows split toning & soft vignette
const CinematicColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 1.0 },
    uNightFactor: { value: 0.0 },
    uSunsetFactor: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uNightFactor;
    uniform float uSunsetFactor;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 raw = texel.rgb;

      if (uStrength <= 0.001) {
        gl_FragColor = texel;
        return;
      }

      vec3 col = max(raw, vec3(0.0));

      // Gentle filmic S-curve contrast in linear HDR space
      vec3 curved = mix(col, col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0)), 0.22);
      col = mix(col, curved, 0.65);

      // Luminance for split-toning (warm lights / cool teal-indigo shadows)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = 1.0 - smoothstep(0.05, 0.55, luma);
      float highlightMask = smoothstep(0.32, 1.15, luma);

      vec3 shadowTint = mix(vec3(0.91, 0.96, 1.06), vec3(0.84, 0.91, 1.10), uNightFactor);
      vec3 highlightTint = mix(vec3(1.07, 1.02, 0.93), vec3(1.12, 0.96, 0.82), uSunsetFactor);

      col = mix(col, col * shadowTint, shadowMask * 0.58);
      col = mix(col, col * highlightTint, highlightMask * 0.55);

      // Controlled cinematic saturation boost (keeps colors rich, never neon-fried)
      float gradedLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(gradedLuma), col, mix(1.08, 1.02, uNightFactor));

      // Subtle cinema vignette framing the viewport edges
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - smoothstep(0.36, 0.88, length(centered) * 1.18) * mix(0.22, 0.34, uNightFactor);
      col *= vig;

      gl_FragColor = vec4(mix(raw, col, uStrength), texel.a);
    }
  `,
};

// 12. DESFOQUE DE MOVIMENTO — Lightweight peripheral radial speed blur (keeps center crisp & HUD sharp)
const SpeedMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurStrength: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uBlurStrength;
    varying vec2 vUv;

    void main() {
      if (uBlurStrength <= 0.002) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      vec2 dir = vUv - vec2(0.5);
      float dist = length(dir);
      // Keep center road & rider crisp; apply smooth radial streak toward periphery
      float radialMask = smoothstep(0.18, 0.72, dist);
      vec2 stepUv = dir * (uBlurStrength * 0.032 * radialMask);
      vec3 acc = texture2D(tDiffuse, vUv).rgb * 0.36;
      acc += texture2D(tDiffuse, vUv - stepUv * 0.45).rgb * 0.24;
      acc += texture2D(tDiffuse, vUv - stepUv * 0.9).rgb * 0.16;
      acc += texture2D(tDiffuse, vUv + stepUv * 0.45).rgb * 0.14;
      acc += texture2D(tDiffuse, vUv + stepUv * 0.9).rgb * 0.10;
      gl_FragColor = vec4(acc, 1.0);
    }
  `,
};

interface TrafficEdge {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  dirX: number;
  dirZ: number;
  len: number;
  width: number;
  speedLimitMs: number;
  fromNode: string;
  toNode: string;
  isDepotSpur: boolean;
}

interface TrafficAgent {
  mesh: THREE.Group;
  proceduralGroup: THREE.Group;
  kitSlot: THREE.Group;
  variant: TrafficVehicleVariant;
  glbAssetId: TrafficGlbId;
  paintColor: number;
  kitApplied: boolean;
  wheels: THREE.Mesh[];
  glbWheels: THREE.Object3D[];
  glbFrontWheels: THREE.Object3D[];
  glbHeadlightMat: THREE.MeshStandardMaterial | null;
  glbTaillightMat: THREE.MeshStandardMaterial | null;
  taillightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightConeMat: THREE.MeshBasicMaterial | null;
  x: number;
  z: number;
  yaw: number;
  prevYaw: number;
  wheelRadius: number;
  wheelSpin: number;
  speed: number;
  maxSpeed: number;
  edgeIndex: number;
  t: number;
  length: number;
  width: number;
  stunTimer: number;
}

interface PedestrianAgent {
  id: string;
  mesh: THREE.Group;
  proceduralGroup: THREE.Group;
  externalSlot: THREE.Group;
  glbAssetId: PersonagemAssetId;
  glbApplied: boolean;
  heightScale: number;
  mixer: THREE.AnimationMixer | null;
  actions: Record<string, THREE.AnimationAction>;
  activeClip: string;
  torsoGroup: THREE.Group;
  head: THREE.Group;
  leftLeg: THREE.Group;
  leftShin: THREE.Group;
  rightLeg: THREE.Group;
  rightShin: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  x: number;
  z: number;
  y: number;
  yaw: number;
  targetYaw: number;
  speed: number;
  baseSpeed: number;
  walkCycle: number;
  headLookYaw: number;
  roadSegId: string;
  t: number;
  dir: 1 | -1;
  side: 1 | -1;
  state:
    | 'walking'
    | 'crossing'
    | 'waiting_to_cross'
    | 'startled'
    | 'fleeing'
    | 'knocked_down'
    | 'walking_to_bench'
    | 'sitting';
  crossingProgress: number;
  waitTime: number;
  startleTimer: number;
  knockdownTimer?: number;
  fleeDirX?: number;
  fleeDirZ?: number;
  benchTarget?: { index: number; x: number; z: number; yaw: number; sitTimer: number };
  crossDecisionTimer: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onToast: (toast: Omit<NotificationToast, 'id'>) => void;
  onLevelUp: (newLevel: number, title: string, perk: string) => void;
  onAssetProgress?: (progress: number, loaded: number, total: number) => void;
}

export class GameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  private world: BuiltWorld;
  public audio: AudioEngine;

  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;
  private lastTickTime = performance.now();

  // Lighting rig & Cinematic Post-Processing
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fog: THREE.FogExp2;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private motionBlurPass: ShaderPass | null = null;
  private cinematicEnvTex: THREE.Texture | null = null;
  private classicEnvTex: THREE.Texture | null = null;
  private currentEnvRegime: EnvironmentRegime = 'day';
  private graphicsSettings: GraphicsSettings = { ...DEFAULT_GRAPHICS_SETTINGS };
  private autoTier: Exclude<GraphicsPreset, 'auto'> = 'medium';
  private lastShadowMapSize = 2048;
  private cinematicMode = true;
  private currentNightFactor = 0;
  private renderElapsed = 0;
  private ambientLight: THREE.AmbientLight;

  // Optional Real OSM City (Vista Alegre, Barra Mansa/RJ) — loaded strictly via dynamic import()
  private realCityManager: any = null;
  private realCityActive = false;
  private realCityStatus: 'loading' | 'real' | 'fallback' = 'loading';
  private realCityProgress: { pct: number; label: string } | null = null;
  private autopilotActive = false;
  private debugHudEnabled = false;
  private realCityLoadTimer: number | null = null;
  private lastRoutePoints: [number, number][] = [];
  private trimmedRoutePoints: [number, number][] = [];
  private trimmedRouteLengthMeters = 0;
  private lastRouteKey = '';
  private lastRouteFromX = 0;
  private lastRouteFromZ = 0;
  private lastRouteLengthMeters = 0;
  private lastSceneDrawCalls = 0;
  private lastSceneTriangles = 0;
  private bypassPostProcess = false;
  private isMobileViewport = false;
  private adaptiveForcedLow = false;
  private perfWindowTime = 0;
  private perfWindowFrames = 0;
  private lowPerfStreak = 0;
  private highPerfStreak = 0;
  private lastVehicleCullX = 0;
  private lastVehicleCullZ = 0;
  private autopilotStats = {
    started: false,
    startTime: 0,
    streets: new Set<string>(),
    crossedBridge: false,
    collisions: 0,
    stuckEvents: 0,
    fpsSum: 0,
    fpsSamples: 0,
    fpsMin: 999,
    lastPosX: 0,
    lastPosZ: 0,
    stuckTimer: 0,
    recoverTimer: 0,
    recoverSign: 1,
    lastLogTimer: 0,
    finished: false,
    failed: false,
    depotLoadCooldown: 0,
  };
  private minimapCache: {
    roads: { x1: number; z1: number; x2: number; z2: number; width: number; isBridge?: boolean; surface?: string }[];
    areas?: { kind: string; name: string; pts: [number, number][] }[];
    depotPos: { x: number; z: number } | null;
    pois: { type: string; name?: string; x: number; z: number }[];
  } | null = null;

  // Game Mode & Progression State
  private mode: GameStateMode = 'TITLE_MENU';
  private money = 350;
  private xp = 0;
  private level = 1;
  private gameTimeMinutes = 540; // 09:00 morning (clear daylight)
  private dayCount = 1;
  private weather: WeatherType = 'ensolarado';
  private weatherTimer = 95;
  private activeEvent: RandomEventType = 'none';
  private activeEventTimer = 0;

  // Player & Vehicle State
  private inVehicle = true;
  private activeVehicleId: VehicleTypeId = 'moto_simples';
  private ownedVehicles: Record<VehicleTypeId, OwnedVehicleState>;
  private vehicleMeshes: Partial<Record<VehicleTypeId, VehicleInstance>> = {};
  private playerChar: ArticulatedCharacter;
  private customerNpc: ReturnType<typeof createCustomerNpc>;
  private assetManager = new ModelAssetManager();
  private courierMixer: THREE.AnimationMixer | null = null;
  private courierActions: Record<string, THREE.AnimationAction> = {};
  private activeCourierClip = '';
  private customerMixer: THREE.AnimationMixer | null = null;
  private customerActions: Record<string, THREE.AnimationAction> = {};
  private activeCustomerClip = '';
  private activeCustomerGlbId: PersonagemAssetId | null = null;
  private kitSwapDirty = false;
  private kitLodTimer = 0;
  private vehicleGlbApplied = new Set<VehicleTypeId>();
  private vehicleDoorOpenTimer = 0;
  private occupiedBenchIndices = new Set<number>();

  private playerX = DEPOT_SPAWN_X;
  private playerZ = DEPOT_SPAWN_Z;
  private playerYaw = DEPOT_SPAWN_YAW; // facing East along Rua das Flores in front of Depósito São Jorge
  private playerVy = 0;
  private playerOnGround = true;
  private carryingOnFoot = false;

  // Vehicle Dynamics & Suspension
  private speedMs = 0;
  private prevSpeedMs = 0;
  private steerAngle = 0;
  private wheelSpin = 0;
  private leanAngle = 0;
  private impactTiltAngle = 0;
  private impactTiltVel = 0;
  private mountBlend = 1.0;
  private suspensionPitch = 0;
  private suspensionRoll = 0;
  private suspensionBounceY = 0;
  private suspensionVelY = 0;
  private charRunCycle = 0;
  private activeGateHouseId: string | null = null;
  private hitstopTimer = 0;
  private cameraShake = 0;
  private fineCooldown = 0;
  private engineSmokeTimer = 0;

  // Spatial Hash Query Buffers (Zero-GC) & Navigation AI (Recast equiv.)
  private nearAabbs: BuildingCollider[] = [];
  private nearCircles: CircleCollider[] = [];
  private navGraph = new CityNavigationGraph();
  private stuckTracker = new StuckAgentTracker();

  // Adaptive Mobile Quality & Performance Metrics
  private frameTimeSum = 0;
  private frameTimeCount = 0;
  private currentFps = 60;
  private lastQualityAdjustTime = 0;
  private adaptiveQualityScale = 1.0;

  // Camera Orbit & Presets (GTA Free Look & 1st Person)
  private cameraMode: CameraMode = 'chase_far';
  private cameraOrbitYaw = DEPOT_SPAWN_YAW;
  private camYawOffset = 0;
  private camPitch = 0.14;
  private camZoom = 1.0;
  private camManualTimer = 0;
  private snapCameraNextFrame = true;
  private isPointerDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private titleOrbitAngle = 0.45;
  private touchSprinting = false;
  private cameraSensitivity = 1.0;
  private cameraSettings: CameraSettings = {
    sensitivity: 1.0,
    invertY: false,
    invertX: false,
    autoCenter: false,
    distanceZoom: 1.0,
    showTouchRotateButtons: true,
  };
  private controlDeadzone = 0.06;

  // Input State (Continuous held vs Edge-triggered justPressed)
  private heldKeys = new Set<string>();
  private justPressedKeys = new Set<string>();
  private touchJoyX = 0;
  private touchJoyY = 0;
  private touchThrottle = false;
  private touchBrake = false;
  private touchHandbrake = false;

  // Delivery & Mission State
  private availableOrders: DeliveryOrder[] = [];
  private activeOrder: DeliveryOrder | null = null;
  private deliveryPhase: ActiveDeliveryPhase | null = null;
  private animTimer = 0;
  private wasInVehicleBeforeAnim = false;
  private customWaypoint: { x: number; z: number; label: string } | null = null;
  private lastDeliverySummary: HudSnapshot['lastDeliverySummary'] = null;

  // Local Leaderboard & Route PB Tracking
  private leaderboard: LeaderboardStats;
  private activeOrderStartTime = 0;
  private activeOrderDistanceTraveled = 0;

  // Milestone Achievements System
  private achievements: Record<string, Achievement>;
  private rainDeliveriesCount = 0;
  private morroDeliveriesCount = 0;
  private totalMechanicalUpgrades = 0;
  private topSpeedReachedKmh = 0;

  // Company & Fleet State
  private company: CompanyState;
  private companyCycleTimer = 0;

  // Traffic Graph & Agents
  private trafficEdges: TrafficEdge[] = [];
  private outgoingEdgesByNode = new Map<string, number[]>();
  private trafficAgents: TrafficAgent[] = [];

  // Pedestrian AI Urban Agents
  private pedestrians: PedestrianAgent[] = [];

  // Particle emission timers
  private exhaustTimer = 0;
  private wheelDustTimer = 0;

  // Industrial smog & fuel vapor haze interpolation factor (0..1)
  private currentSmog = 0;

  // Vehicle Radio & Gas Market News State
  private radioStationId: RadioStationId = 'bossa_samba';
  private lastActiveRadioStationId: RadioStationId = 'bossa_samba';
  private radioTrackIndex = 0;
  private radioNewsIndex = 0;
  private radioTrackTimer = 0;
  private radioNewsBreakTimer = 38;
  private radioNewsBreakRemaining = 0;
  private activeNewsClip: GasNewsClip | null = null;

  // Sync timers
  private hudSyncTimer = 0;
  private saveTimer = 0;

  // 5 QA Test Agents Engine
  public testAgents: TestAgentsEngine;

  // Multiplayer Online / Simulated Layer (never overwrites single-player save)
  private mpManager: MultiplayerManager | null = null;
  private mpState: MultiplayerManagerState | null = null;
  private mpUnsub: (() => void) | null = null;
  private remotePlayersRenderer: RemotePlayersRenderer | null = null;
  private isMultiplayerSession = false;
  private activeMpRoomCode: string | null = null;
  private lastMpSeedAttempt = 0;
  private soloBackup: {
    money: number;
    xp: number;
    level: number;
    gameTimeMinutes: number;
    weather: WeatherType;
    inVehicle: boolean;
    activeVehicleId: VehicleTypeId;
    playerX: number;
    playerZ: number;
    playerYaw: number;
    ownedVehicles: Record<VehicleTypeId, OwnedVehicleState>;
    ownedIds: VehicleTypeId[];
    activeOrder: DeliveryOrder | null;
    deliveryPhase: ActiveDeliveryPhase | null;
    availableOrders: DeliveryOrder[];
  } | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.audio = new AudioEngine();
    this.testAgents = new TestAgentsEngine(this);
    const isPublicHost = (() => {
      if (typeof window === 'undefined') return true;
      const host = window.location.hostname || '';
      return host.endsWith('.web.app') || host.endsWith('.firebaseapp.com');
    })();
    this.autopilotActive = (() => {
      if (typeof window === 'undefined' || isPublicHost) return false;
      try {
        return new URLSearchParams(window.location.search).get('autopilot') === '1';
      } catch {
        return false;
      }
    })();
    this.debugHudEnabled = (() => {
      if (typeof window === 'undefined' || isPublicHost) return false;
      try {
        return new URLSearchParams(window.location.search).get('debug') === '1';
      } catch {
        return false;
      }
    })();

    // 1. Software WebGL Detection (Three.js Skill Standard)
    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // 2. Renderer Setup
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.info.autoReset = false;
    this.isMobileViewport = this.detectMobileViewport();
    const maxDpr = this.isMobileViewport ? 1.15 : Math.max(window.innerWidth, window.innerHeight) >= 960 ? 1.25 : 1.5;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 0.7 : Math.min(window.devicePixelRatio || 1, maxDpr),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // WebGL context loss safety
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    // 3. Scene, Camera & Studio Environment Reflections
    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0x93c5fd, 0.0022);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(0x7dd3fc);

    this.camera = new THREE.PerspectiveCamera(
      58,
      width / height,
      0.25,
      this.isSoftwareGl ? 360 : 680,
    );

    if (!this.isSoftwareGl) {
      const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      this.classicEnvTex = pmremGenerator.fromScene(
        new RoomEnvironment(),
        0.04,
      ).texture;
      pmremGenerator.dispose();
      // 5. REFLEXOS: Procedural city-horizon-sky PMREM map for crisp reflections on glass, cars & water
      this.cinematicEnvTex = createCinematicEnvironment(this.renderer);
      this.scene.environment = this.cinematicEnvTex;
    }

    // 4. Balanced Warm/Cool 3-Point Outdoor Lighting Rig (always legible at dawn/day/night)
    this.ambientLight = new THREE.AmbientLight(0xe0f2fe, 0.34);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(
      0xcce8ff,
      0x7c8276,
      this.isSoftwareGl ? 1.2 : 1.05,
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.85);
    this.sunLight.position.set(90, 140, 80);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    const d = 85;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // 5. Procedural Textures & Open World (upgraded async with CC0 1K PBR sets)
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const initialTier = this.isSoftwareGl
      ? 'low'
      : this.graphicsSettings.preset === 'auto'
        ? this.autoTier
        : this.graphicsSettings.preset;
    const initialAniso =
      initialTier === 'low' ? 1 : initialTier === 'medium' ? Math.min(4, maxAniso) : Math.min(8, maxAniso);
    this.textures = createProceduralTextures(initialAniso);
    this.world = buildOpenWorld(this.scene, this.textures);
    // Keep procedural city hidden from frame 0 until Barra Mansa 3D mounts cleanly
    this.world.setProceduralCityVisible(false, true);

    void this.textures.loadExternalPbrTextures(initialTier, initialAniso, (bundle) => {
      if (this.disposed) return;
      this.world.applyExternalPbrTextures(bundle);
    });

    // 6. Initialize State & Load Autosave if available
    this.ownedVehicles = this.createDefaultVehicles();
    this.company = this.createDefaultCompany();
    this.leaderboard = this.createDefaultLeaderboard();
    this.achievements = this.createDefaultAchievements();
    this.loadFromStorage();
    this.audio.setRadioStation(this.radioStationId);
    this.audio.setRadioSuspended(true);

    // 7. Create Articulated Player, Customer NPC & Active Vehicle Mesh (GLB-only rigs; hide procedural rigs)
    this.playerChar = createPlayerCharacter();
    this.playerChar.proceduralGroup.visible = false;
    this.playerChar.carriedCylinder.clear();
    this.playerChar.carriedCylinder.visible = false;
    this.scene.add(this.playerChar.root);

    this.customerNpc = createCustomerNpc();
    this.customerNpc.proceduralGroup.visible = false;
    this.customerNpc.root.visible = false;
    this.scene.add(this.customerNpc.root);

    this.ensureVehicleMesh(this.activeVehicleId);
    this.syncVehicleVisuals();

    // 8. Spawn AI Traffic, Pedestrians & Company Fleet (hidden until/unless fallback mode)
    this.spawnTrafficAgents();
    this.spawnPedestrianAgents();
    for (let i = 0; i < this.trafficAgents.length; i++) {
      this.trafficAgents[i].mesh.visible = false;
    }
    for (let i = 0; i < this.pedestrians.length; i++) {
      this.pedestrians[i].mesh.visible = false;
    }

    // 9. Populate Initial Orders & Starter Mission
    this.refreshAvailableOrders();
    if (!this.activeOrder && this.availableOrders.length > 0) {
      // Auto-assign a friendly starter delivery on new career so the player has an immediate objective!
      if (this.company.totalDeliveriesCompleted === 0 && this.xp === 0) {
        const starter = this.availableOrders[0];
        this.acceptOrder(starter.id, true);
      }
    }

    // 10. Setup Cinematic Post-Processing Pipeline (GPU/Android only; software WebGL renders direct)
    if (!this.isSoftwareGl) {
      const composer = new EffectComposer(this.renderer);
      const renderPass = new RenderPass(this.scene, this.camera);
      const origRenderPass = renderPass.render.bind(renderPass);
      renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
        renderer.info.reset();
        origRenderPass(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
        this.lastSceneDrawCalls = renderer.info.render.calls;
        this.lastSceneTriangles = renderer.info.render.triangles;
      };
      composer.addPass(renderPass);

      // Half-resolution bloom keeps Android FPS high while making headlights, lamps & signs glow
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
        0.26, // subtle filmic strength
        0.42, // soft radius
        0.84, // high threshold so bright daytime sky never washes out
      );
      composer.addPass(bloom);

      const grade = new ShaderPass(CinematicColorGradingShader);
      composer.addPass(grade);

      const motionBlur = new ShaderPass(SpeedMotionBlurShader);
      composer.addPass(motionBlur);

      const output = new OutputPass();
      composer.addPass(output);

      this.composer = composer;
      this.bloomPass = bloom;
      this.gradePass = grade;
      this.motionBlurPass = motionBlur;
      this.applyGraphicsSettings(false);
      this.renderer.compile(this.scene, this.camera);
    } else {
      this.applyGraphicsSettings(false);
    }

    // 11. Bind Events, Render Immediate Frame & Start Loop
    this.bindEvents();
    this.updateTitleShowcase(0);
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.info.reset();
      this.renderer.render(this.scene, this.camera);
      this.lastSceneDrawCalls = this.renderer.info.render.calls;
      this.lastSceneTriangles = this.renderer.info.render.triangles;
    }
    this.pushHudSnapshot();
    this.tick();

    // 12. Async Blender GLB preload (non-blocking; uses procedural fallback if no .glb files exist)
    void this.preloadBlenderAssets();

    // 13. Schedule async dynamic load of real Vista Alegre OSM city (never blocks menu/Frame 1)
    this.scheduleRealCityLoad();
  }

  private surfaceY(x: number, z: number): number {
    if (this.realCityActive && this.realCityManager?.getSurfaceY) {
      return this.realCityManager.getSurfaceY(x, z);
    }
    return groundHeightAt(x, z);
  }

  private getActiveWorldBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    if (this.realCityActive && this.realCityManager?.getWorldBounds) {
      const b = this.realCityManager.getWorldBounds();
      return {
        minX: b.minX + 18,
        maxX: b.maxX - 18,
        minZ: b.minZ + 18,
        maxZ: b.maxZ - 18,
      };
    }
    const h = WORLD_HALF_SIZE - 12;
    return { minX: -h, maxX: h, minZ: -h, maxZ: h };
  }

  private getActiveDepotPos(): { x: number; z: number; yaw: number; streetName: string } {
    if (this.realCityActive && this.realCityManager) {
      const sp = this.realCityManager.getSpawnPos?.();
      if (sp) return sp;
      const dp = this.realCityManager.getDepotPos?.();
      if (dp) return dp;
    }
    return {
      x: DEPOT_SPAWN_X,
      z: DEPOT_SPAWN_Z,
      yaw: DEPOT_SPAWN_YAW,
      streetName: getStreetNameAt(DEPOT_SPAWN_X, DEPOT_SPAWN_Z),
    };
  }

  private getActiveDepotMarkerPos(): { x: number; z: number } {
    if (this.realCityActive && this.realCityManager) {
      const dp = this.realCityManager.getDepotPos?.();
      if (dp) return { x: dp.x, z: dp.z };
    }
    return { x: -120, z: 91 };
  }

  private getActivePois(): typeof WORLD_POIS {
    if (this.realCityActive && this.realCityManager) {
      const realPois = this.realCityManager.getRealPois?.();
      if (Array.isArray(realPois) && realPois.length > 0) return realPois;
    }
    return WORLD_POIS;
  }

  private getActiveStreetName(x: number, z: number): string {
    if (this.realCityActive && this.realCityManager) {
      const realName = this.realCityManager.getStreetNameAt?.(x, z);
      if (realName && typeof realName === 'string') return realName;
    }
    return getStreetNameAt(x, z);
  }

  private computeRoute(
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    forceRefresh = false,
  ): { points: [number, number][]; lengthMeters: number; crossesBridge?: boolean } {
    const key = `${Math.round(toX)},${Math.round(toZ)},${this.realCityActive ? 'r' : 'p'}`;
    const moved = Math.hypot(fromX - this.lastRouteFromX, fromZ - this.lastRouteFromZ);
    if (!forceRefresh && key === this.lastRouteKey && moved < 8.0 && this.lastRoutePoints.length >= 2) {
      return { points: this.lastRoutePoints, lengthMeters: this.lastRouteLengthMeters };
    }

    let result: { points: [number, number][]; lengthMeters: number; crossesBridge?: boolean };
    if (this.realCityActive && this.realCityManager?.findGpsRoutePointsWithLength) {
      result = this.realCityManager.findGpsRoutePointsWithLength(fromX, fromZ, toX, toZ);
    } else {
      result = this.navGraph.findPathPointsWithLength(fromX, fromZ, toX, toZ);
    }

    this.lastRouteKey = key;
    this.lastRouteFromX = fromX;
    this.lastRouteFromZ = fromZ;
    this.lastRoutePoints = result.points;
    this.lastRouteLengthMeters = result.lengthMeters;
    return result;
  }

  /**
   * Projects player onto active route polyline and keeps ONLY points strictly ahead
   * so the 3D GPS ribbon never draws behind the vehicle or folds in a V shape.
   */
  private trimRouteForward(
    points: [number, number][],
    px: number,
    pz: number,
    yaw: number,
  ): { points: [number, number][]; lengthMeters: number; offRouteDist: number } {
    if (points.length < 2) {
      return { points: [], lengthMeters: 0, offRouteDist: 0 };
    }
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);

    let bestSeg = 0;
    let bestT = 0;
    let bestPt: [number, number] = points[0];
    let bestScore = Infinity;
    let bestDist = Infinity;

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const lenSq = dx * dx + dz * dz;
      const t = lenSq < 1e-6 ? 0 : THREE.MathUtils.clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / lenSq, 0, 1);
      const cx = a[0] + dx * t;
      const cz = a[1] + dz * t;
      const d = Math.hypot(px - cx, pz - cz);
      const segLen = Math.sqrt(lenSq);
      const dirAlign = segLen > 1e-4 ? (dx * fx + dz * fz) / segLen : 0;
      const score = d + (dirAlign < -0.55 ? 6.0 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestDist = d;
        bestSeg = i;
        bestT = t;
        bestPt = [cx, cz];
      }
    }

    // Build forward tail starting from bestPt
    const tail: [number, number][] = [bestPt];
    for (let i = bestSeg + 1; i < points.length; i++) {
      const p = points[i];
      const prev = tail[tail.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= 0.6 || i === points.length - 1) {
        tail.push(p);
      }
    }
    // If bestT already hit the very end of the route
    if (tail.length < 2) {
      const last = points[points.length - 1];
      return {
        points: [[px, pz], last],
        lengthMeters: Math.hypot(last[0] - px, last[1] - pz),
        offRouteDist: bestDist,
      };
    }

    // Advance ribbon start ~2.0m ahead along the route so it never renders behind the bumper
    let advance = Math.min(2.2, bestDist < 12 ? 2.0 : 0.0);
    // Don't trim away the entire final stretch
    let remainingTotal = 0;
    for (let i = 0; i < tail.length - 1; i++) {
      remainingTotal += Math.hypot(tail[i + 1][0] - tail[i][0], tail[i + 1][1] - tail[i][1]);
    }
    if (remainingTotal <= 6.5) advance = 0;

    let out: [number, number][] = [];
    if (advance > 0.1) {
      let acc = 0;
      for (let i = 0; i < tail.length - 1; i++) {
        const a = tail[i];
        const b = tail[i + 1];
        const segL = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (acc + segL >= advance) {
          const frac = segL > 1e-4 ? (advance - acc) / segL : 0;
          const startPt: [number, number] = [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
          out = [startPt, ...tail.slice(i + 1)];
          break;
        }
        acc += segL;
      }
    }
    if (out.length < 2) {
      out = tail;
    }

    // Compute exact remaining meters along trimmed polyline
    let len = bestDist > 1.5 ? bestDist * 0.5 : 0;
    for (let i = 0; i < out.length - 1; i++) {
      len += Math.hypot(out[i + 1][0] - out[i][0], out[i + 1][1] - out[i][1]);
    }

    // If vehicle jumped back before bestT on a tiny segment, ensure bestT didn't cause issues
    void bestT;
    return { points: out, lengthMeters: len, offRouteDist: bestDist };
  }

  private scheduleRealCityLoad(): void {
    if (typeof window === 'undefined') return;
    this.realCityLoadTimer = window.setTimeout(() => {
      this.realCityLoadTimer = null;
      void this.loadRealCityAsync();
    }, 150);
  }

  private async loadRealCityAsync(): Promise<void> {
    if (this.disposed || this.realCityActive) return;
    this.realCityStatus = 'loading';
    this.realCityProgress = { pct: 4, label: 'Conectando mapa 3D…' };
    this.pushHudSnapshot();
    try {
      const mod = await import('../city/realCityManager');
      if (this.disposed) return;
      const mgr = mod.RealCityManager.getInstance();
      const ok = await mgr.initialize((pct: number, label: string) => {
        if (this.disposed) return;
        this.realCityProgress = { pct, label };
        this.pushHudSnapshot();
      }, this.assetManager);
      if (this.disposed) return;
      if (!ok || !mgr.isRealCityActive() || !mgr.builtScene || !mgr.cityModel) {
        console.warn('[GameEngine] Barra Mansa OSM indisponível — mantendo cidade procedural.');
        this.realCityStatus = 'fallback';
        this.realCityProgress = null;
        this.pushHudSnapshot();
        return;
      }

      // Mount real 3D Barra Mansa city & hide procedural city + flat ground plane
      this.realCityManager = mgr;
      this.realCityActive = true;
      this.realCityStatus = 'real';
      this.realCityProgress = null;
      this.world.setProceduralCityVisible(false, true);
      this.world.setPlanarReflection(false, 256);
      // Tighten shadow frustum around player & extend linear fog to cover distant LOD skyline cleanly
      const sd = 48;
      this.sunLight.shadow.camera.left = -sd;
      this.sunLight.shadow.camera.right = sd;
      this.sunLight.shadow.camera.top = sd;
      this.sunLight.shadow.camera.bottom = -sd;
      this.sunLight.shadow.camera.updateProjectionMatrix();
      const lodParams = this.getRealCityLodParams();
      this.scene.fog = new THREE.Fog(0xbfd8f5, lodParams.fogNear, lodParams.fogFar);
      if (!this.scene.children.includes(mgr.builtScene.rootGroup)) {
        this.scene.add(mgr.builtScene.rootGroup);
      }

      // Rebuild collision broadphase & camera ray-march colliders from real GLB buildings & GLB obstacles
      const realColSys = mgr.getCollisionSystem();
      const realColliders: BuildingCollider[] = [
        ...realColSys.validBuildings,
        ...realColSys.propColliders,
      ].map((b: { minX: number; maxX: number; minZ: number; maxZ: number }) => ({
        minX: b.minX,
        maxX: b.maxX,
        minZ: b.minZ,
        maxZ: b.maxZ,
      }));
      this.world.colliders = realColliders;
      this.world.spatialGrid.rebuild(realColliders, []);

      // Safely hide & pause procedural traffic/pedestrians in real city mode (no ghost collisions)
      for (let i = 0; i < this.trafficAgents.length; i++) {
        this.trafficAgents[i].mesh.visible = false;
        this.trafficAgents[i].mesh.position.set(0, -999, 0);
      }
      for (let i = 0; i < this.pedestrians.length; i++) {
        this.pedestrians[i].mesh.visible = false;
        this.pedestrians[i].mesh.position.set(0, -999, 0);
      }

      // Snap player & owned fleet onto real Vista Alegre connected road segment near depot
      const spawn = mgr.getSpawnPos() ?? { x: 1.7, z: 3.0, yaw: 0, streetName: 'Vista Alegre' };
      this.playerX = spawn.x;
      this.playerZ = spawn.z;
      this.playerYaw = spawn.yaw;
      this.cameraOrbitYaw = spawn.yaw;
      this.snapCameraNextFrame = true;

      const vehIds = Object.keys(this.ownedVehicles) as VehicleTypeId[];
      vehIds.forEach((id, idx) => {
        const vState = this.ownedVehicles[id];
        if (!vState) return;
        if (id === this.activeVehicleId) {
          vState.x = spawn.x;
          vState.z = spawn.z;
          vState.y = this.surfaceY(spawn.x, spawn.z);
          vState.yaw = spawn.yaw;
        } else {
          // Keep spare vehicles well clear of spawn & chase camera (>= 28m away along connected road)
          const parkDist = 34 + idx * 14;
          const lateralSign = idx % 2 === 0 ? 1 : -1;
          const rawX = spawn.x + Math.sin(spawn.yaw) * parkDist + Math.cos(spawn.yaw) * lateralSign * 12;
          const rawZ = spawn.z + Math.cos(spawn.yaw) * parkDist - Math.sin(spawn.yaw) * lateralSign * 12;
          const snapped = mgr.snapToNearestRoad(rawX, rawZ);
          const distFromSpawn = snapped ? Math.hypot(snapped.x - spawn.x, snapped.z - spawn.z) : 0;
          if (snapped && distFromSpawn >= 22) {
            vState.x = snapped.x;
            vState.z = snapped.z;
            vState.y = this.surfaceY(snapped.x, snapped.z);
            vState.yaw = snapped.yaw;
          } else {
            const sideX = spawn.x + Math.cos(spawn.yaw) * (24 + idx * 10) * lateralSign;
            const sideZ = spawn.z - Math.sin(spawn.yaw) * (24 + idx * 10) * lateralSign;
            const snappedSide = mgr.snapToNearestRoad(sideX, sideZ);
            vState.x = snappedSide ? snappedSide.x : sideX;
            vState.z = snappedSide ? snappedSide.z : sideZ;
            vState.y = this.surfaceY(vState.x, vState.z);
            vState.yaw = snappedSide ? snappedSide.yaw : spawn.yaw;
          }
        }
      });
      this.syncVehicleVisuals();
      this.syncRealCityLodAndFog(spawn.x, spawn.z);

      // Cache minimap data once so every HUD push is cheap
      this.minimapCache = mgr.getMinimapData();
      this.lastRouteKey = '';

      // Refresh orders with real Dijkstra-verified Barra Mansa / Vista Alegre addresses
      const hadStarterOrder =
        this.company.totalDeliveriesCompleted === 0 &&
        this.xp === 0 &&
        Boolean(this.activeOrder);
      this.refreshAvailableOrders();
      if ((hadStarterOrder || !this.activeOrder) && this.availableOrders.length > 0 && this.company.totalDeliveriesCompleted === 0 && this.xp === 0) {
        this.activeOrder = null;
        this.deliveryPhase = null;
        this.acceptOrder(this.availableOrders[0].id, true);
      }

      if (this.mode === 'TITLE_MENU') {
        this.updateTitleShowcase(0);
      }
      this.updateActiveWaypoint();
      this.pushHudSnapshot();
    } catch (err) {
      console.warn('[GameEngine] Falha ao carregar Barra Mansa OSM (fallback procedural mantido):', err);
      this.realCityActive = false;
      this.realCityStatus = 'fallback';
      this.realCityProgress = null;
      this.realCityManager = null;
      this.pushHudSnapshot();
    }
  }

  private courierGlbApplied = false;

  private tryAttachCourierGlb(): void {
    if (this.courierGlbApplied) return;
    const assetId = this.assetManager.isGlbReady('player_courier')
      ? 'player_courier'
      : this.assetManager.isGlbReady('char_worker_male')
        ? 'char_worker_male'
        : null;
    if (!assetId) return;

    const inst = this.assetManager.instantiate(assetId);
    if (!inst) return;
    this.playerChar.externalSlot.clear();
    this.playerChar.externalSlot.add(inst.root);
    this.playerChar.externalSlot.visible = true;
    this.playerChar.proceduralGroup.visible = false;
    this.courierMixer = inst.mixer;
    this.courierActions = inst.actions;
    this.courierGlbApplied = true;
    this.playCourierClip(this.inVehicle ? 'dirigir' : 'idle', 0.1);
  }

  private applyGlbCylinders(): void {
    if (!this.assetManager.isGlbReady('gas_cylinder_p13')) return;
    if (!this.playerChar.carriedCylinder.userData.glbAttached) {
      const cylInst = this.assetManager.instantiate('gas_cylinder_p13');
      if (cylInst) {
        this.playerChar.carriedCylinder.clear();
        this.playerChar.carriedCylinder.add(cylInst.root);
        this.playerChar.carriedCylinder.userData.glbAttached = true;
      }
    }
    (Object.keys(this.vehicleMeshes) as VehicleTypeId[]).forEach((id) => {
      const vInst = this.vehicleMeshes[id];
      if (!vInst) return;
      vInst.cylinderMeshes.forEach((cm) => {
        if (cm.userData.glbAttached) return;
        const cylInst = this.assetManager.instantiate('gas_cylinder_p13');
        if (cylInst) {
          cm.clear();
          cm.add(cylInst.root);
          cm.userData.glbAttached = true;
        }
      });
    });
  }

  private async preloadBlenderAssets(): Promise<void> {
    const unsub = this.assetManager.onAssetLoaded((loadedId) => {
      if (this.disposed) return;
      if (loadedId === 'player_courier' || loadedId === 'char_worker_male') {
        this.tryAttachCourierGlb();
      } else if (loadedId === 'gas_cylinder_p13') {
        this.applyGlbCylinders();
      } else {
        this.kitSwapDirty = true;
      }
    });

    await this.assetManager.preloadAll((progress, loaded, total) => {
      if (this.disposed) return;
      this.callbacks.onAssetProgress?.(progress, loaded, total);
    });
    unsub();
    if (this.disposed) return;

    this.tryAttachCourierGlb();
    this.applyGlbCylinders();
    this.kitSwapDirty = true;
    this.processPendingKitSwaps(18);
  }

  private getPreferredPlayerVehicleGlb(typeId: VehicleTypeId): AnyAssetId | null {
    switch (typeId) {
      case 'picape_util':
        return this.assetManager.isGlbReady('utility_car')
          ? 'utility_car'
          : 'rally_pickup_cuscuz';
      case 'pickup_riacho':
        return this.assetManager.isGlbReady('carro_destaque')
          ? 'carro_destaque'
          : 'rally_pickup_riacho';
      case 'van_cafune':
        return 'rally_van_cafune';
      case 'fiorino':
        return 'street_minivan_pudim';
      case 'kombi':
        return 'rally_van_correio';
      case 'moto_simples':
      case 'moto_carga':
        if (this.assetManager.isGlbReady('motorcycle_cg125')) return 'motorcycle_cg125';
        if (this.assetManager.isGlbReady('moto_destaque')) return 'moto_destaque';
        if (this.assetManager.isGlbReady('moto_entregador')) return 'moto_entregador';
        return null;
      default:
        return null;
    }
  }

  private tryAttachPlayerVehicleGlb(typeId: VehicleTypeId, forceReapply = false): boolean {
    if (!forceReapply && this.vehicleGlbApplied.has(typeId)) return false;
    const assetId = this.getPreferredPlayerVehicleGlb(typeId);
    if (!assetId || !this.assetManager.isGlbReady(assetId)) return false;

    const vInst = this.vehicleMeshes[typeId];
    if (!vInst || !vInst.externalSlot) return false;

    const vState = this.ownedVehicles[typeId];
    const spec = VEHICLE_SPECS[typeId];
    const customTint =
      vState && vState.colorHex !== spec.defaultColor ? vState.colorHex : undefined;

    const glb = this.assetManager.instantiate(assetId, {
      tintPaintColor: customTint,
    });
    if (!glb) return false;

    vInst.externalSlot.clear();
    vInst.externalSlot.add(glb.root);
    vInst.externalSlot.visible = true;
    vInst.proceduralBodyGroup.visible = false;
    if (!spec.isMoto && glb.vehicleRig.wheels.length > 0) {
      vInst.wheels.forEach((w) => {
        w.visible = false;
      });
    }

    vInst.glbActive = true;
    vInst.glbWheels = glb.vehicleRig.wheels;
    vInst.glbFrontWheels = glb.vehicleRig.frontWheels;
    vInst.glbDoorsL = glb.vehicleRig.doorsL;
    vInst.glbDoorsR = glb.vehicleRig.doorsR;
    vInst.glbHeadlightMat = glb.vehicleRig.headlightMat;
    vInst.glbTaillightMat = glb.vehicleRig.taillightMat;

    // Calibrate P13 cylinder positions & left-hand driver seat for GLB proportions
    if (typeId === 'picape_util' || typeId === 'pickup_riacho') {
      vInst.riderSeatAnchor.set(0.36, 0.78, 0.14);
      vInst.cylinderMeshes.forEach((cm, idx) => {
        const row = Math.floor(idx / 3);
        const col = idx % 3;
        cm.position.set((col - 1) * 0.36, 0.78, -0.86 - row * 0.40);
      });
    } else if (typeId === 'van_cafune' || typeId === 'fiorino' || typeId === 'kombi') {
      const roofY = typeId === 'van_cafune' ? 2.31 : typeId === 'fiorino' ? 1.88 : 2.22;
      vInst.riderSeatAnchor.set(0.36, 0.84, typeId === 'kombi' ? 0.85 : 0.65);
      vInst.cylinderMeshes.forEach((cm) => {
        cm.position.y = roofY;
      });
    }

    this.vehicleGlbApplied.add(typeId);
    return true;
  }

  private processPendingKitSwaps(maxSwaps = 6): void {
    if (!this.kitSwapDirty) return;

    let swapsDone = 0;
    let remainingReady = false;

    // 0. Attach GLBs onto player owned & depot vehicles immediately when ready
    for (const id of Object.keys(VEHICLE_SPECS) as VehicleTypeId[]) {
      if (!this.vehicleMeshes[id] || this.vehicleGlbApplied.has(id)) continue;
      if (swapsDone >= maxSwaps) {
        remainingReady = true;
        break;
      }
      if (this.tryAttachPlayerVehicleGlb(id)) {
        swapsDone++;
      }
    }

    // 0b. Attach Quaternius CC0 rigged animated characters to up to 16 nearest/featured pedestrians
    const maxGlbPeds = this.isSoftwareGl
      ? 6
      : this.graphicsSettings.preset === 'low' ||
          (this.graphicsSettings.preset === 'auto' && this.autoTier === 'low')
        ? 10
        : 16;
    let activeGlbPedCount = 0;
    for (let i = 0; i < this.pedestrians.length; i++) {
      if (this.pedestrians[i].glbApplied) activeGlbPedCount++;
    }
    if (!this.realCityActive && activeGlbPedCount < maxGlbPeds) {
      for (let i = 0; i < this.pedestrians.length && activeGlbPedCount < maxGlbPeds; i++) {
        const ped = this.pedestrians[i];
        if (ped.glbApplied) continue;
        if (!this.assetManager.isGlbReady(ped.glbAssetId)) continue;
        if (swapsDone >= maxSwaps) {
          remainingReady = true;
          break;
        }
        const inst = this.assetManager.instantiate(ped.glbAssetId, {
          scaleX: ped.heightScale,
          scaleY: ped.heightScale,
          scaleZ: ped.heightScale,
        });
        if (inst) {
          ped.externalSlot.clear();
          ped.externalSlot.add(inst.root);
          ped.externalSlot.visible = true;
          ped.proceduralGroup.visible = false;
          ped.mixer = inst.mixer;
          ped.actions = inst.actions;
          ped.glbApplied = true;
          this.playPedestrianClip(ped, 'walk', 0.05, THREE.MathUtils.clamp(ped.speed / 1.45, 0.65, 1.35));
          activeGlbPedCount++;
          swapsDone++;
        }
      }
    }

    if (!this.realCityActive) {
      // 1. Swap traffic vehicles (12 CC0 hatch/sedan/wagon/SUV/pickup/van/minivan + bus)
      for (let i = 0; i < this.trafficAgents.length; i++) {
        const ag = this.trafficAgents[i];
        if (ag.kitApplied) continue;
        const glbId = ag.glbAssetId;
        if (!this.assetManager.isGlbReady(glbId)) continue;

        if (swapsDone >= maxSwaps) {
          remainingReady = true;
          break;
        }

        const inst = this.assetManager.instantiate(
          glbId,
          ag.variant === 'bus'
            ? {
                tintPaintColor: ag.paintColor,
                scaleX: 1.05,
                scaleY: 1.12,
                scaleZ: 1.24,
              }
            : undefined,
        );
        if (inst) {
          ag.kitSlot.clear();
          ag.kitSlot.add(inst.root);
          ag.kitSlot.visible = true;
          ag.proceduralGroup.visible = false;
          ag.glbWheels = inst.vehicleRig.wheels;
          ag.glbFrontWheels = inst.vehicleRig.frontWheels;
          ag.glbHeadlightMat = inst.vehicleRig.headlightMat;
          ag.glbTaillightMat = inst.vehicleRig.taillightMat;
          ag.kitApplied = true;
          swapsDone++;
        }
      }

      // 2. Swap nearby city buildings & scenic modular street slots first (nearest-first within budget)
      const slots = this.world.kitSlots;
      const px = this.playerX;
      const pz = this.playerZ;

      while (swapsDone < maxSwaps) {
        let bestIdx = -1;
        let bestDistSq = Infinity;

        for (let i = 0; i < slots.length; i++) {
          const s = slots[i];
          if (s.applied) continue;
          if (!this.assetManager.isGlbReady(s.id)) continue;
          const dx = s.x - px;
          const dz = s.z - pz;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }

        if (bestIdx === -1) break;

        const slot = slots[bestIdx];
        const inst = this.assetManager.instantiate(slot.id, {
          scaleX: slot.scaleX,
          scaleY: slot.scaleY,
          scaleZ: slot.scaleZ,
        });
        if (inst) {
          slot.kitSlot.clear();
          slot.kitSlot.add(inst.root);
          slot.kitSlot.visible = true;
          if (slot.fallbackGroup) {
            slot.fallbackGroup.visible = false;
          }
          slot.applied = true;
          swapsDone++;
        } else {
          slot.applied = true;
        }
      }

      if (swapsDone >= maxSwaps && !remainingReady) {
        for (let i = 0; i < slots.length; i++) {
          if (!slots[i].applied && this.assetManager.isGlbReady(slots[i].id)) {
            remainingReady = true;
            break;
          }
        }
      }
    }

    if (!remainingReady) {
      this.kitSwapDirty = false;
    }
  }

  private updateKitDistanceLod(dt: number): void {
    if (this.realCityActive) return;
    this.kitLodTimer += dt;
    if (this.kitLodTimer < 0.25) return;
    this.kitLodTimer = 0;

    const tier =
      this.graphicsSettings.preset === 'auto' ? this.autoTier : this.graphicsSettings.preset;
    const maxDist = this.isSoftwareGl
      ? 230
      : tier === 'low'
        ? 255
        : tier === 'medium'
          ? 320
          : 410;
    const maxDistSq = maxDist * maxDist;

    const cx = this.camera.position.x;
    const cz = this.camera.position.z;
    const slots = this.world.kitSlots;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const dx = s.x - cx;
      const dz = s.z - cz;
      const shouldShow = dx * dx + dz * dz <= maxDistSq;
      if (s.rootGroup.visible !== shouldShow) {
        s.rootGroup.visible = shouldShow;
      }
    }
  }

  private playCourierClip(preferred: string, fadeSec = 0.22): void {
    if (!this.courierMixer) return;
    const keys = Object.keys(this.courierActions);
    if (keys.length === 0) return;

    const aliasMap: Record<string, string[]> = {
      dirigir: ['dirigir', 'sitdown', 'idle'],
      andar: ['andar', 'walk', 'run'],
      correr: ['correr', 'run', 'walk'],
      carregar: ['carregar', 'walk_carry', 'run_carry', 'pickup', 'walk'],
      entregar: ['entregar', 'pickup', 'victory', 'idle'],
      idle: ['idle', 'standup'],
    };
    const candidates = aliasMap[preferred] ?? [preferred, 'idle'];
    let targetKey = keys[0];
    for (let i = 0; i < candidates.length; i++) {
      if (this.courierActions[candidates[i]]) {
        targetKey = candidates[i];
        break;
      }
    }

    if (this.activeCourierClip === targetKey) return;
    const nextAction = this.courierActions[targetKey];
    const prevAction = this.activeCourierClip ? this.courierActions[this.activeCourierClip] : null;
    nextAction.enabled = true;
    nextAction.setEffectiveWeight(1);
    nextAction.reset().fadeIn(fadeSec).play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.fadeOut(fadeSec);
    }
    this.activeCourierClip = targetKey;
  }

  public getAssetStatusReport(): AssetStatusReport {
    return this.assetManager.getStatusReport();
  }

  private createDefaultVehicles(): Record<VehicleTypeId, OwnedVehicleState> {
    const result = {} as Record<VehicleTypeId, OwnedVehicleState>;
    (Object.keys(VEHICLE_SPECS) as VehicleTypeId[]).forEach((id) => {
      const spec = VEHICLE_SPECS[id];
      let spawnX = DEPOT_SPAWN_X;
      let spawnZ = DEPOT_SPAWN_Z;
      let spawnYaw = DEPOT_SPAWN_YAW;
      let loaded = 0;

      if (id === 'moto_simples') {
        loaded = 2;
      } else if (id === 'picape_util') {
        spawnX = DEPOT_GARAGE_X;
        spawnZ = DEPOT_GARAGE_Z;
        spawnYaw = DEPOT_GARAGE_YAW;
        loaded = 4;
      } else if (id === 'pickup_riacho') {
        spawnX = DEPOT_PICKUP_RIACHO_X;
        spawnZ = DEPOT_PICKUP_RIACHO_Z;
        spawnYaw = DEPOT_PICKUP_RIACHO_YAW;
        loaded = 6;
      } else if (id === 'van_cafune') {
        spawnX = DEPOT_VAN_CAFUNE_X;
        spawnZ = DEPOT_VAN_CAFUNE_Z;
        spawnYaw = DEPOT_VAN_CAFUNE_YAW;
        loaded = 8;
      }

      result[id] = {
        typeId: id,
        colorHex: spec.defaultColor,
        engineLevel: 1,
        cargoLevel: 1,
        fuel: 100,
        health: 100,
        x: spawnX,
        y: groundHeightAt(spawnX, spawnZ),
        z: spawnZ,
        yaw: spawnYaw,
        loadedCylinders: loaded,
        damage: {
          frontDentZ: 0,
          frontDentY: 0,
          twistAngleY: 0,
          forkBendAngle: 0,
          mirrorDroopLeft: 0,
          mirrorDroopRight: 0,
          headlightBroken: false,
        },
      };
    });
    return result;
  }

  private createDefaultCompany(): CompanyState {
    return {
      depotLevel: 1,
      stockFull: 8,
      stockEmpty: 2,
      maxStock: DEPOT_UPGRADE_TIERS[0].maxStock,
      employees: INITIAL_EMPLOYEES.map((e) => ({ ...e })),
      branches: INITIAL_BRANCHES.map((b) => ({ ...b })),
      totalDeliveriesCompleted: 0,
      totalRevenue: 0,
      lastCycleProfit: 0,
    };
  }

  public hasSavedGame(): boolean {
    try {
      return Boolean(localStorage.getItem(SAVE_STORAGE_KEY));
    } catch {
      return false;
    }
  }

  private saveToStorage(): void {
    if (this.isMultiplayerSession) return;
    try {
      const payload = {
        money: this.money,
        xp: this.xp,
        level: this.level,
        gameTimeMinutes: this.gameTimeMinutes,
        dayCount: this.dayCount,
        weather: this.weather,
        inVehicle: this.inVehicle,
        activeVehicleId: this.activeVehicleId,
        playerX: this.playerX,
        playerZ: this.playerZ,
        playerYaw: this.playerYaw,
        ownedVehicles: this.ownedVehicles,
        ownedIds: this.getOwnedVehicleIds(),
        company: this.company,
        leaderboard: this.leaderboard,
        achievements: this.achievements,
        rainDeliveriesCount: this.rainDeliveriesCount,
        morroDeliveriesCount: this.morroDeliveriesCount,
        totalMechanicalUpgrades: this.totalMechanicalUpgrades,
        topSpeedReachedKmh: this.topSpeedReachedKmh,
        radioStationId: this.radioStationId,
        cameraSettings: this.cameraSettings,
        cameraMode: this.cameraMode,
        graphicsSettings: this.graphicsSettings,
        lastSavedAt: Date.now(),
      };
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota/storage restrictions
    }
  }

  private loadFromStorage(): void {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (typeof data.money === 'number') this.money = data.money;
      if (typeof data.xp === 'number') this.xp = data.xp;
      if (typeof data.level === 'number') this.level = data.level;
      if (typeof data.gameTimeMinutes === 'number') {
        // Prevent resuming into dark night when starting a session (keeps saved progression untouched)
        this.gameTimeMinutes =
          data.gameTimeMinutes < 360 || data.gameTimeMinutes >= 1140
            ? 540
            : data.gameTimeMinutes;
      }
      if (typeof data.dayCount === 'number') this.dayCount = data.dayCount;
      if (data.weather && (data.weather === 'ensolarado' || data.weather === 'nublado' || data.weather === 'chuva')) {
        this.weather = data.weather;
      }
      if (typeof data.inVehicle === 'boolean') this.inVehicle = data.inVehicle;
      if (data.activeVehicleId && VEHICLE_SPECS[data.activeVehicleId as VehicleTypeId]) {
        this.activeVehicleId = data.activeVehicleId;
      }
      if (typeof data.playerX === 'number') this.playerX = data.playerX;
      if (typeof data.playerZ === 'number') this.playerZ = data.playerZ;
      if (typeof data.playerYaw === 'number') this.playerYaw = data.playerYaw;
      if (typeof data.radioStationId === 'string') {
        const valid = RADIO_STATIONS.some((s) => s.id === data.radioStationId);
        if (valid) {
          this.radioStationId = data.radioStationId as RadioStationId;
          if (this.radioStationId !== 'off') {
            this.lastActiveRadioStationId = this.radioStationId;
          }
        }
      }
      if (Array.isArray(data.ownedIds)) {
        data.ownedIds.forEach((id: VehicleTypeId) => {
          if (VEHICLE_SPECS[id]) this.ownedSet.add(id);
        });
      }
      if (data.ownedVehicles) {
        (Object.keys(VEHICLE_SPECS) as VehicleTypeId[]).forEach((id) => {
          if (data.ownedVehicles[id]) {
            this.ownedVehicles[id] = {
              ...this.ownedVehicles[id],
              ...data.ownedVehicles[id],
            };
          }
        });
      }
      // Guarantee starter utility vehicles are owned & safely parked at depot on old saves
      this.ownedSet.add('moto_simples');
      this.ownedSet.add('picape_util');
      this.ownedSet.add('pickup_riacho');
      this.ownedSet.add('van_cafune');
      if (!data.ownedVehicles?.picape_util || !isValidCitySpawn(this.ownedVehicles.picape_util.x, this.ownedVehicles.picape_util.z, isInRiverChannel)) {
        this.ownedVehicles.picape_util.x = DEPOT_GARAGE_X;
        this.ownedVehicles.picape_util.z = DEPOT_GARAGE_Z;
        this.ownedVehicles.picape_util.y = groundHeightAt(DEPOT_GARAGE_X, DEPOT_GARAGE_Z);
        this.ownedVehicles.picape_util.yaw = DEPOT_GARAGE_YAW;
      }
      if (!data.ownedVehicles?.pickup_riacho || !isValidCitySpawn(this.ownedVehicles.pickup_riacho.x, this.ownedVehicles.pickup_riacho.z, isInRiverChannel)) {
        this.ownedVehicles.pickup_riacho.x = DEPOT_PICKUP_RIACHO_X;
        this.ownedVehicles.pickup_riacho.z = DEPOT_PICKUP_RIACHO_Z;
        this.ownedVehicles.pickup_riacho.y = groundHeightAt(DEPOT_PICKUP_RIACHO_X, DEPOT_PICKUP_RIACHO_Z);
        this.ownedVehicles.pickup_riacho.yaw = DEPOT_PICKUP_RIACHO_YAW;
      }
      if (!data.ownedVehicles?.van_cafune || !isValidCitySpawn(this.ownedVehicles.van_cafune.x, this.ownedVehicles.van_cafune.z, isInRiverChannel)) {
        this.ownedVehicles.van_cafune.x = DEPOT_VAN_CAFUNE_X;
        this.ownedVehicles.van_cafune.z = DEPOT_VAN_CAFUNE_Z;
        this.ownedVehicles.van_cafune.y = groundHeightAt(DEPOT_VAN_CAFUNE_X, DEPOT_VAN_CAFUNE_Z);
        this.ownedVehicles.van_cafune.yaw = DEPOT_VAN_CAFUNE_YAW;
      }
      if (data.cameraSettings && typeof data.cameraSettings.sensitivity === 'number') {
        this.cameraSettings = {
          ...this.cameraSettings,
          ...data.cameraSettings,
        };
      }
      if (data.cameraMode) {
        this.cameraMode = data.cameraMode;
      }
      if (data.graphicsSettings && typeof data.graphicsSettings === 'object') {
        const gs = data.graphicsSettings as Partial<GraphicsSettings>;
        const validPreset: GraphicsPreset =
          gs.preset === 'low' || gs.preset === 'medium' || gs.preset === 'high' || gs.preset === 'auto'
            ? gs.preset
            : DEFAULT_GRAPHICS_SETTINGS.preset;
        this.graphicsSettings = {
          preset: validPreset,
          planarReflection:
            typeof gs.planarReflection === 'boolean'
              ? gs.planarReflection
              : DEFAULT_GRAPHICS_SETTINGS.planarReflection,
          volumetricLight:
            typeof gs.volumetricLight === 'boolean'
              ? gs.volumetricLight
              : DEFAULT_GRAPHICS_SETTINGS.volumetricLight,
          bloom:
            typeof gs.bloom === 'boolean'
              ? gs.bloom
              : DEFAULT_GRAPHICS_SETTINGS.bloom,
          motionBlur:
            typeof gs.motionBlur === 'boolean'
              ? gs.motionBlur
              : DEFAULT_GRAPHICS_SETTINGS.motionBlur,
          shadows:
            typeof gs.shadows === 'boolean'
              ? gs.shadows
              : DEFAULT_GRAPHICS_SETTINGS.shadows,
          gpuParticles:
            typeof gs.gpuParticles === 'boolean'
              ? gs.gpuParticles
              : DEFAULT_GRAPHICS_SETTINGS.gpuParticles,
        };
      }
      if (data.company) {
        this.company = {
          ...this.company,
          ...data.company,
          employees: INITIAL_EMPLOYEES.map((def) => {
            const saved = data.company.employees?.find((e: { id: string }) => e.id === def.id);
            return saved ? { ...def, hired: Boolean(saved.hired) } : { ...def };
          }),
          branches: INITIAL_BRANCHES.map((def) => {
            const saved = data.company.branches?.find((b: { id: string }) => b.id === def.id);
            return saved ? { ...def, owned: Boolean(saved.owned) } : { ...def };
          }),
        };
      }
      if (data.leaderboard && data.leaderboard.routes) {
        this.leaderboard = {
          ...this.createDefaultLeaderboard(),
          ...data.leaderboard,
          routes: {
            ...this.createDefaultLeaderboard().routes,
            ...data.leaderboard.routes,
          },
          recentRuns: Array.isArray(data.leaderboard.recentRuns)
            ? data.leaderboard.recentRuns
            : [],
        };
      }
      if (data.achievements) {
        this.achievements = {
          ...this.createDefaultAchievements(),
          ...data.achievements,
        };
      }
      if (typeof data.rainDeliveriesCount === 'number') this.rainDeliveriesCount = data.rainDeliveriesCount;
      if (typeof data.morroDeliveriesCount === 'number') this.morroDeliveriesCount = data.morroDeliveriesCount;
      if (typeof data.totalMechanicalUpgrades === 'number') this.totalMechanicalUpgrades = data.totalMechanicalUpgrades;
      if (typeof data.topSpeedReachedKmh === 'number') this.topSpeedReachedKmh = data.topSpeedReachedKmh;

      // SPAWN SANITIZATION (Priority Max): protect against old/corrupt saves spawning on empty green field
      const playerOk = isValidCitySpawn(this.playerX, this.playerZ, isInRiverChannel);
      const activeVeh = this.ownedVehicles[this.activeVehicleId];
      const vehOk = activeVeh ? isValidCitySpawn(activeVeh.x, activeVeh.z, isInRiverChannel) : false;
      // Also avoid legacy empty-field yard spot (-114, 88) inside bare block
      const nearLegacySpot = Math.hypot(this.playerX - -114, this.playerZ - 88) < 10;
      if (!playerOk || nearLegacySpot) {
        this.playerX = DEPOT_SPAWN_X;
        this.playerZ = DEPOT_SPAWN_Z;
        this.playerYaw = DEPOT_SPAWN_YAW;
        this.cameraOrbitYaw = DEPOT_SPAWN_YAW;
        this.snapCameraNextFrame = true;
      }
      if (activeVeh && (!vehOk || Math.hypot(activeVeh.x - -114, activeVeh.z - 88) < 10)) {
        activeVeh.x = DEPOT_SPAWN_X;
        activeVeh.z = DEPOT_SPAWN_Z;
        activeVeh.y = groundHeightAt(DEPOT_SPAWN_X, DEPOT_SPAWN_Z);
        activeVeh.yaw = DEPOT_SPAWN_YAW;
      }
    } catch {
      // Ignore corrupt save
    }
  }

  private createDefaultLeaderboard(): LeaderboardStats {
    return {
      routes: JSON.parse(JSON.stringify(INITIAL_ROUTES)),
      recentRuns: [],
      totalEarningsAllTime: 0,
      fastestOverallTimeSec: null,
      highestSinglePayout: 0,
      totalGoldMedals: 0,
      totalSilverMedals: 0,
      totalBronzeMedals: 0,
    };
  }

  public getRouteIdForOrder(ord: DeliveryOrder): string {
    if (ord.district === 'morro') return 'route_centro_morro';
    if (ord.district === 'industrial') return 'route_centro_industrial';
    if (ord.district === 'jardim') return 'route_centro_jardim';
    if (ord.district === 'vila_nova') return 'route_centro_vila';
    if (ord.district === 'rodovia') return 'route_centro_rodovia';
    return 'route_express_geral';
  }

  public getLeaderboard(): LeaderboardStats {
    return this.leaderboard;
  }

  public resetLeaderboard(): void {
    this.leaderboard = this.createDefaultLeaderboard();
    this.saveToStorage();
    this.pushHudSnapshot();
    this.callbacks.onToast({
      title: 'Recordes zerados',
      detail: 'Seus melhores tempos e medalhas foram reiniciados.',
      tone: 'info',
    });
  }

  public focusRoute(route: RouteRecord): void {
    const found = this.availableOrders.find(
      (o) => this.getRouteIdForOrder(o) === route.routeId,
    );
    if (found) {
      this.callbacks.onToast({
        title: `Pedido encontrado: ${route.routeName}`,
        detail: `Cliente ${found.clientName} em ${found.districtName}. Aceite no Celular!`,
        tone: 'success',
      });
    } else {
      this.callbacks.onToast({
        title: `Rota: ${route.routeName}`,
        detail: `Destino: ${route.toDistrict}. Novos pedidos surgem a cada minuto!`,
        tone: 'info',
      });
    }
  }

  private createDefaultAchievements(): Record<string, Achievement> {
    return JSON.parse(JSON.stringify(INITIAL_ACHIEVEMENTS));
  }

  public checkAchievements(reason?: string): void {
    let newlyUnlocked = false;

    const setProgress = (id: string, val: number) => {
      const ach = this.achievements[id];
      if (!ach) return;
      ach.currentProgress = Math.min(ach.targetProgress, Math.max(ach.currentProgress, val));
      if (!ach.unlocked && ach.currentProgress >= ach.targetProgress) {
        ach.unlocked = true;
        ach.unlockedAt = Date.now();
        newlyUnlocked = true;
        this.callbacks.onToast({
          title: `🏆 CONQUISTA DESBLOQUEADA!`,
          detail: `${ach.title} — ${ach.description} (+R$ ${ach.rewardCash} no Celular!)`,
          tone: 'success',
        });
        this.audio.playLevelUp();
      }
    };

    setProgress('first_delivery', this.company.totalDeliveriesCompleted);
    setProgress('ten_deliveries', this.company.totalDeliveriesCompleted);
    setProgress('hundred_deliveries', this.company.totalDeliveriesCompleted);
    setProgress('first_upgrade', this.totalMechanicalUpgrades);
    setProgress('master_mechanic', this.totalMechanicalUpgrades);
    setProgress('fleet_owner', this.getOwnedVehicleIds().length);
    setProgress('rain_driver', this.rainDeliveriesCount);
    setProgress('morro_climber', this.morroDeliveriesCount);
    setProgress('first_employee', this.company.employees.filter((e) => e.hired).length);
    setProgress('speed_demon', Math.round(this.topSpeedReachedKmh));
    setProgress('gold_collector', this.leaderboard.totalGoldMedals);
    setProgress('depot_upgrade', this.company.depotLevel);

    if (newlyUnlocked) {
      this.saveToStorage();
      this.pushHudSnapshot();
    }
  }

  public claimAchievementReward(id: string): void {
    this.audio.unlock();
    const ach = this.achievements[id];
    if (!ach || !ach.unlocked || ach.claimed) return;

    ach.claimed = true;
    this.money += ach.rewardCash;
    this.addXp(ach.rewardXp);
    this.audio.playPayment(false);

    this.callbacks.onToast({
      title: `Bônus Resgatado: ${ach.title}`,
      detail: `+R$ ${ach.rewardCash.toLocaleString('pt-BR')} e +${ach.rewardXp} XP creditados com sucesso!`,
      tone: 'success',
    });

    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public getAchievementState(): AchievementState {
    const list = Object.values(this.achievements);
    const totalUnlocked = list.filter((a) => a.unlocked).length;
    const totalClaimed = list.filter((a) => a.claimed).length;
    const unclaimedCount = list.filter((a) => a.unlocked && !a.claimed).length;

    return {
      achievements: JSON.parse(JSON.stringify(this.achievements)),
      totalUnlocked,
      totalClaimed,
      unclaimedCount,
    };
  }

  public forceSaveGame(): boolean {
    try {
      this.saveToStorage();
      return true;
    } catch {
      return false;
    }
  }

  public exportSaveBackup(): string {
    return this.testAgents.exportSaveData();
  }

  public importSaveBackup(json: string): { success: boolean; error?: string } {
    return this.testAgents.importSaveData(json);
  }

  public getTestAgentsEngine(): TestAgentsEngine {
    return this.testAgents;
  }

  public resetCareer(): void {
    try {
      localStorage.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // Ignore
    }
    this.money = 350;
    this.xp = 0;
    this.level = 1;
    this.gameTimeMinutes = 540;
    this.dayCount = 1;
    this.weather = 'ensolarado';
    this.activeEvent = 'none';
    this.inVehicle = true;
    this.activeVehicleId = 'moto_simples';
    this.ownedSet = new Set<VehicleTypeId>(['moto_simples', 'picape_util', 'pickup_riacho', 'van_cafune']);
    this.ownedVehicles = this.createDefaultVehicles();
    this.company = this.createDefaultCompany();
    const spawn = this.getActiveDepotPos();
    this.playerX = spawn.x;
    this.playerZ = spawn.z;
    this.playerYaw = spawn.yaw;
    this.cameraOrbitYaw = spawn.yaw;
    this.snapCameraNextFrame = true;
    this.impactTiltAngle = 0;
    this.impactTiltVel = 0;
    this.speedMs = 0;
    this.prevSpeedMs = 0;
    this.suspensionPitch = 0;
    this.suspensionRoll = 0;
    this.suspensionBounceY = 0;
    this.suspensionVelY = 0;
    this.carryingOnFoot = false;
    this.activeOrder = null;
    this.deliveryPhase = null;
    this.lastDeliverySummary = null;
    if (this.activeGateHouseId) {
      const gh = this.world.customerGates.get(this.activeGateHouseId);
      if (gh) {
        gh.pivot.rotation.y = 0;
        gh.bellRing.scale.setScalar(1);
      }
      this.activeGateHouseId = null;
    }

    // Remove non-starter vehicle meshes
    (Object.keys(this.vehicleMeshes) as VehicleTypeId[]).forEach((id) => {
      if (VEHICLE_SPECS[id].price > 0 && this.vehicleMeshes[id]) {
        this.scene.remove(this.vehicleMeshes[id]!.root);
        delete this.vehicleMeshes[id];
        this.vehicleGlbApplied.delete(id);
      }
    });
    this.ensureVehicleMesh('moto_simples');
    this.ensureVehicleMesh('picape_util');
    this.ensureVehicleMesh('pickup_riacho');
    this.ensureVehicleMesh('van_cafune');
    this.kitSwapDirty = true;
    this.syncVehicleVisuals();
    this.refreshAvailableOrders();
    if (this.availableOrders.length > 0) {
      this.acceptOrder(this.availableOrders[0].id, true);
    }
    this.mode = 'PLAYING';
    this.radioStationId = 'bossa_samba';
    this.lastActiveRadioStationId = 'bossa_samba';
    this.radioTrackIndex = 0;
    this.radioTrackTimer = 0;
    this.radioNewsBreakRemaining = 0;
    this.activeNewsClip = null;
    this.audio.setNewsBreakActive(false);
    this.audio.setRadioStation('bossa_samba');
    this.audio.setRadioSuspended(false);
    this.snapCameraNextFrame = true;
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  private ensureVehicleMesh(typeId: VehicleTypeId): VehicleInstance {
    if (!this.vehicleMeshes[typeId]) {
      const vState = this.ownedVehicles[typeId];
      const spec = VEHICLE_SPECS[typeId];
      const inst = createVehicleMesh(typeId, vState.colorHex, vState.cargoLevel, this.textures);
      // Clear procedural P13 cylinder children so only CC0 botijao_p13.glb renders when loaded
      inst.cylinderMeshes.forEach((cm) => {
        cm.clear();
        cm.userData.glbAttached = false;
      });
      // Prevent flashing procedural 4-wheel car box before GLB finishes attaching
      if (!spec.isMoto) {
        inst.proceduralBodyGroup.visible = false;
        inst.wheels.forEach((w) => {
          w.visible = false;
        });
      }
      this.scene.add(inst.root);
      this.vehicleMeshes[typeId] = inst;
      this.applyGlbCylinders();
      if (!this.tryAttachPlayerVehicleGlb(typeId)) {
        this.kitSwapDirty = true;
      }
    }
    return this.vehicleMeshes[typeId]!;
  }

  private getMaxCargoCapacity(typeId: VehicleTypeId): number {
    const spec = VEHICLE_SPECS[typeId];
    const vState = this.ownedVehicles[typeId];
    const bonus = vState.cargoLevel === 2 ? 1 : vState.cargoLevel === 3 ? 2 : 0;
    return spec.cargoCapacity + bonus;
  }

  private syncVehicleVisuals(): void {
    // Keep nearby owned vehicles visible at their parked world positions (cull far spare fleet in real city)
    (Object.keys(VEHICLE_SPECS) as VehicleTypeId[]).forEach((id) => {
      const owned = this.isVehicleOwned(id);
      if (!owned) {
        if (this.vehicleMeshes[id]) {
          this.vehicleMeshes[id]!.root.visible = false;
        }
        return;
      }

      const vState = this.ownedVehicles[id];
      const inst = this.ensureVehicleMesh(id);
      const isFarSpare =
        this.realCityActive &&
        id !== this.activeVehicleId &&
        Math.hypot(vState.x - this.playerX, vState.z - this.playerZ) > 95;
      inst.root.visible = !isFarSpare;
      inst.bodyPaintMat.color.setHex(vState.colorHex);

      // Position parked vehicles cleanly at their saved world coordinates
      if (id !== this.activeVehicleId || !this.inVehicle) {
        const gy = this.surfaceY(vState.x, vState.z);
        vState.y = gy;
        inst.root.position.set(vState.x, gy, vState.z);
        inst.root.rotation.set(0, vState.yaw, 0);
      }

      if (!isFarSpare) {
        // Apply procedural damage textures, cracked headlights, and physical mesh deformation
        applyVehicleDamageState(inst, vState.health, vState.damage, this.textures);

        // Update visible 3D P13 blue gas cylinders mounted on each vehicle
        inst.cylinderMeshes.forEach((cm, idx) => {
          cm.visible = idx < vState.loadedCylinders;
        });
      }
    });
    this.lastVehicleCullX = this.playerX;
    this.lastVehicleCullZ = this.playerZ;
  }

  private updateSpareVehicleVisibility(): void {
    if (!this.realCityActive) return;
    if (Math.hypot(this.playerX - this.lastVehicleCullX, this.playerZ - this.lastVehicleCullZ) < 18) {
      return;
    }
    this.lastVehicleCullX = this.playerX;
    this.lastVehicleCullZ = this.playerZ;
    (Object.keys(VEHICLE_SPECS) as VehicleTypeId[]).forEach((id) => {
      if (id === this.activeVehicleId || !this.isVehicleOwned(id)) return;
      const inst = this.vehicleMeshes[id];
      const vState = this.ownedVehicles[id];
      if (!inst || !vState) return;
      const shouldShow = Math.hypot(vState.x - this.playerX, vState.z - this.playerZ) <= 95;
      if (inst.root.visible !== shouldShow) {
        inst.root.visible = shouldShow;
      }
    });
  }

  private buildTrafficNetwork(): void {
    const asphaltSegs = ROAD_SEGMENTS.filter((s) => s.surface === 'asphalt');
    this.trafficEdges = [];
    this.outgoingEdgesByNode.clear();

    const nodeKey = (x: number, z: number) => `${Math.round(x)}_${Math.round(z)}`;
    const addEdge = (edge: TrafficEdge) => {
      const idx = this.trafficEdges.length;
      this.trafficEdges.push(edge);
      const list = this.outgoingEdgesByNode.get(edge.fromNode) || [];
      list.push(idx);
      this.outgoingEdgesByNode.set(edge.fromNode, list);
    };

    asphaltSegs.forEach((seg) => {
      const isVertical = Math.abs(seg.x2 - seg.x1) < 0.5;
      const splitTs = new Set<number>([0, 1]);

      asphaltSegs.forEach((other) => {
        if (other.id === seg.id) return;
        const otherVert = Math.abs(other.x2 - other.x1) < 0.5;
        if (isVertical === otherVert) return;

        if (isVertical) {
          const minX = Math.min(other.x1, other.x2);
          const maxX = Math.max(other.x1, other.x2);
          const minZ = Math.min(seg.z1, seg.z2);
          const maxZ = Math.max(seg.z1, seg.z2);
          if (seg.x1 >= minX - 0.5 && seg.x1 <= maxX + 0.5 && other.z1 >= minZ - 0.5 && other.z1 <= maxZ + 0.5) {
            const t = (other.z1 - seg.z1) / (seg.z2 - seg.z1);
            if (t > 0.001 && t < 0.999) splitTs.add(Number(t.toFixed(5)));
          }
        } else {
          const minZ = Math.min(other.z1, other.z2);
          const maxZ = Math.max(other.z1, other.z2);
          const minX = Math.min(seg.x1, seg.x2);
          const maxX = Math.max(seg.x1, seg.x2);
          if (seg.z1 >= minZ - 0.5 && seg.z1 <= maxZ + 0.5 && other.x1 >= minX - 0.5 && other.x1 <= maxX + 0.5) {
            const t = (other.x1 - seg.x1) / (seg.x2 - seg.x1);
            if (t > 0.001 && t < 0.999) splitTs.add(Number(t.toFixed(5)));
          }
        }
      });

      const sorted = Array.from(splitTs).sort((a, b) => a - b);
      const isDepotSpur = seg.id === 'ns_deposito_acesso';

      for (let i = 0; i < sorted.length - 1; i++) {
        const t1 = sorted[i];
        const t2 = sorted[i + 1];
        if (t2 - t1 < 0.002) continue;

        const ax = THREE.MathUtils.lerp(seg.x1, seg.x2, t1);
        const az = THREE.MathUtils.lerp(seg.z1, seg.z2, t1);
        const bx = THREE.MathUtils.lerp(seg.x1, seg.x2, t2);
        const bz = THREE.MathUtils.lerp(seg.z1, seg.z2, t2);
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 6) continue;

        const dirX = dx / len;
        const dirZ = dz / len;
        const speedLimitMs = seg.speedLimit / 3.6;

        addEdge({
          x1: ax,
          z1: az,
          x2: bx,
          z2: bz,
          dirX,
          dirZ,
          len,
          width: seg.width,
          speedLimitMs,
          fromNode: nodeKey(ax, az),
          toNode: nodeKey(bx, bz),
          isDepotSpur,
        });

        addEdge({
          x1: bx,
          z1: bz,
          x2: ax,
          z2: az,
          dirX: -dirX,
          dirZ: -dirZ,
          len,
          width: seg.width,
          speedLimitMs,
          fromNode: nodeKey(bx, bz),
          toNode: nodeKey(ax, az),
          isDepotSpur,
        });
      }
    });
  }

  private spawnTrafficAgents(): void {
    this.buildTrafficNetwork();

    const variants: TrafficVehicleVariant[] = [
      'hatch',
      'sedan',
      'suv',
      'pickup',
      'hatch',
      'van',
      'wagon',
      'minivan',
      'hatch',
      'suv',
      'sedan',
      'pickup',
      'van',
      'minivan',
      'wagon',
      'bus',
    ];
    const cityEdgeIndices = this.trafficEdges
      .map((e, idx) => ({ e, idx }))
      .filter((item) => !item.e.isDepotSpur)
      .map((item) => item.idx);

    if (cityEdgeIndices.length === 0) return;

    // Find Rua das Flores edges near DEPOT_SPAWN so cars are visible on frame #1!
    const floresEdges = this.trafficEdges
      .map((e, idx) => ({ e, idx }))
      .filter(
        (item) =>
          !item.e.isDepotSpur &&
          Math.abs(item.e.z1 - 40) < 2 &&
          Math.abs(item.e.z2 - 40) < 2 &&
          Math.min(item.e.x1, item.e.x2) <= -55 &&
          Math.max(item.e.x1, item.e.x2) >= -145,
      )
      .map((item) => item.idx);

    const totalVehicles = 32;
    for (let i = 0; i < totalVehicles; i++) {
      let edgeIndex: number;
      let t: number;
      if (i < 3 && floresEdges.length > 0) {
        // Guarantee starter cars right along Rua das Flores in front of the spawn camera
        edgeIndex = floresEdges[i % floresEdges.length];
        t = i === 0 ? 0.56 : i === 1 ? 0.78 : 0.32;
      } else {
        edgeIndex = cityEdgeIndices[(i * 3) % cityEdgeIndices.length];
        t = 0.15 + ((i * 0.23) % 0.72);
      }
      const edge = this.trafficEdges[edgeIndex];
      const variant = variants[i % variants.length];
      const built = createTrafficVehicleMesh(variant, this.textures, i);
      this.scene.add(built.root);

      const rightX = -edge.dirZ;
      const rightZ = edge.dirX;
      const laneOffset = edge.width * 0.24;
      const x = edge.x1 + (edge.x2 - edge.x1) * t + rightX * laneOffset;
      const z = edge.z1 + (edge.z2 - edge.z1) * t + rightZ * laneOffset;
      const yaw = Math.atan2(edge.dirX, edge.dirZ);

      built.root.position.set(x, groundHeightAt(x, z), z);
      built.root.rotation.set(0, yaw, 0);

      const baseCruising =
        variant === 'bus'
          ? Math.min(edge.speedLimitMs, 11.2)
          : Math.min(edge.speedLimitMs, 13.5 + (i % 4) * 1.3);

      this.trafficAgents.push({
        mesh: built.root,
        proceduralGroup: built.proceduralGroup,
        kitSlot: built.kitSlot,
        variant: built.variant,
        glbAssetId: built.glbAssetId,
        paintColor: built.paintColor,
        kitApplied: false,
        wheels: built.wheels,
        glbWheels: [],
        glbFrontWheels: [],
        glbHeadlightMat: null,
        glbTaillightMat: null,
        taillightMat: built.taillightMat,
        headlightMat: built.headlightMat,
        headlightConeMat: built.headlightConeMat,
        x,
        z,
        yaw,
        prevYaw: yaw,
        wheelRadius: built.wheelRadius,
        wheelSpin: 0,
        speed: baseCruising * 0.65,
        maxSpeed: baseCruising,
        edgeIndex,
        t,
        length: built.length,
        width: built.width,
        stunTimer: 0,
      });
    }
  }

  private spawnPedestrianAgents(): void {
    const sidewalkSegs = ROAD_SEGMENTS.filter((s) => s.hasSidewalk);
    if (sidewalkSegs.length === 0) return;

    const floresSeg = sidewalkSegs.find((s) => s.id === 'ew_flores');
    const totalPedestrians = 38;
    for (let i = 0; i < totalPedestrians; i++) {
      const seg = i < 4 && floresSeg ? floresSeg : sidewalkSegs[i % sidewalkSegs.length];
      const variantIndex = i % 6;
      const built = createPedestrianMesh(variantIndex);
      this.scene.add(built.root);

      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz) || 1;
      const dirX = dx / len;
      const dirZ = dz / len;

      // Put first 4 pedestrians directly on Rua das Flores sidewalks visible from Depot spawn!
      const t =
        i < 4 && floresSeg
          ? [0.29, 0.33, 0.37, 0.24][i]
          : 0.08 + ((i * 0.17) % 0.84);
      const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const dir: 1 | -1 = (i + Math.floor(i / 2)) % 2 === 0 ? 1 : -1;
      const normX = -dirZ * side;
      const normZ = dirX * side;
      const laneOffset = seg.width * 0.5 + 1.15;

      const x = seg.x1 + dx * t + normX * laneOffset;
      const z = seg.z1 + dz * t + normZ * laneOffset;
      const y = groundHeightAt(x, z);
      const yaw = Math.atan2(dirX * dir, dirZ * dir);

      built.root.position.set(x, y, z);
      built.root.rotation.set(0, yaw, 0);

      const baseSpeed = 1.25 + (i % 4) * 0.1;
      const glbAssetId = PERSONAGEM_ASSET_IDS[i % PERSONAGEM_ASSET_IDS.length];
      const heightScale = 0.94 + ((i * 7) % 10) * 0.013;

      this.pedestrians.push({
        id: `ped_${i}`,
        mesh: built.root,
        proceduralGroup: built.proceduralGroup,
        externalSlot: built.externalSlot,
        glbAssetId,
        glbApplied: false,
        heightScale,
        mixer: null,
        actions: {},
        activeClip: '',
        torsoGroup: built.torsoGroup,
        head: built.head,
        leftLeg: built.leftLeg,
        leftShin: built.leftShin,
        rightLeg: built.rightLeg,
        rightShin: built.rightShin,
        leftArm: built.leftArm,
        rightArm: built.rightArm,
        x,
        z,
        y,
        yaw,
        targetYaw: yaw,
        speed: baseSpeed,
        baseSpeed,
        walkCycle: Math.random() * Math.PI * 2,
        headLookYaw: 0,
        roadSegId: seg.id,
        t,
        dir,
        side,
        state: 'walking',
        crossingProgress: 0,
        waitTime: 0,
        startleTimer: 0,
        crossDecisionTimer: 10 + Math.random() * 22,
      });
    }
  }

  // --- Public Controls for React UI ---

  public setMode(newMode: GameStateMode): void {
    this.audio.unlock();
    const prevMode = this.mode;
    this.mode = newMode;
    this.heldKeys.clear();
    if (newMode === 'PLAYING') {
      this.lastTickTime = performance.now();
      if (prevMode === 'TITLE_MENU') {
        this.snapCameraNextFrame = true;
      }
    }
    this.audio.setRadioSuspended(newMode !== 'PLAYING' || !this.inVehicle);
    this.pushHudSnapshot();
  }

  public cycleCameraMode(): void {
    const order: CameraMode[] = [
      'chase_far',
      'chase_close',
      'first_person',
      'hood',
      'top_down',
    ];
    const nextIdx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[nextIdx];
    this.camYawOffset = 0;
    this.pushHudSnapshot();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.camYawOffset = 0;
    this.pushHudSnapshot();
  }

  public toggleMute(): void {
    this.audio.setMuted(!this.audio.muted);
    this.pushHudSnapshot();
  }

  public toggleMusic(): void {
    if (this.radioStationId === 'off') {
      this.selectRadioStation(this.lastActiveRadioStationId || 'bossa_samba');
    } else {
      this.selectRadioStation('off');
    }
  }

  public cycleRadioStation(dir: 1 | -1 = 1): void {
    if (!this.inVehicle) return;
    const idx = RADIO_STATIONS.findIndex((s) => s.id === this.radioStationId);
    const nextIdx = (idx + dir + RADIO_STATIONS.length) % RADIO_STATIONS.length;
    this.selectRadioStation(RADIO_STATIONS[nextIdx].id);
  }

  public selectRadioStation(stationId: RadioStationId): void {
    this.audio.unlock();
    this.radioStationId = stationId;
    if (stationId !== 'off') {
      this.lastActiveRadioStationId = stationId;
    }
    this.radioTrackIndex = 0;
    this.radioTrackTimer = 0;
    this.radioNewsBreakRemaining = 0;
    this.audio.setNewsBreakActive(false);
    this.audio.playRadioTuneClick();
    this.audio.setRadioStation(stationId);
    this.audio.setRadioSuspended(this.mode !== 'PLAYING' || !this.inVehicle);

    if (stationId === 'noticias_gas') {
      this.triggerNextGasNewsClip(true);
    } else {
      this.activeNewsClip = null;
    }

    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public nextRadioContent(): void {
    if (!this.inVehicle || this.radioStationId === 'off') return;
    this.audio.playRadioTuneClick();
    if (this.radioStationId === 'noticias_gas' || this.radioNewsBreakRemaining > 0) {
      this.triggerNextGasNewsClip(true);
    } else {
      const info = getStationInfo(this.radioStationId);
      this.radioTrackIndex = (this.radioTrackIndex + 1) % info.tracks.length;
      this.radioTrackTimer = 0;
    }
    this.pushHudSnapshot();
  }

  public setTimePreset(hour: number): void {
    this.gameTimeMinutes = hour * 60;
    this.pushHudSnapshot();
  }

  public setWeatherPreset(w: WeatherType): void {
    this.weather = w;
    this.weatherTimer = 110;
    this.pushHudSnapshot();
  }

  public setTouchJoystick(jx: number, jy: number): void {
    const mag = Math.hypot(jx, jy);
    if (mag < this.controlDeadzone) {
      this.touchJoyX = 0;
      this.touchJoyY = 0;
      return;
    }
    // High-fidelity analog curve (slight exponential curve for buttery smooth micro-adjustments)
    const normalizedMag = Math.min(1, (mag - this.controlDeadzone) / (1 - this.controlDeadzone));
    const curvedMag = Math.pow(normalizedMag, 1.25);
    const angle = Math.atan2(jy, jx);
    this.touchJoyX = Math.cos(angle) * curvedMag;
    this.touchJoyY = Math.sin(angle) * curvedMag;
  }

  public setTouchPedals(throttle: boolean, brake: boolean, handbrake: boolean): void {
    this.touchThrottle = throttle;
    this.touchBrake = brake;
    this.touchHandbrake = handbrake;
  }

  public setTouchSprint(sprint: boolean): void {
    this.touchSprinting = sprint;
  }

  public triggerJump(): void {
    if (this.playerOnGround && !this.inVehicle) {
      this.playerVy = 6.4;
      this.playerOnGround = false;
      this.audio.playStep(0.9);
    }
  }

  public rotateCamera(dx: number, dy: number): void {
    if (this.mode !== 'PLAYING') return;
    const sens = this.cameraSettings.sensitivity;
    const invX = this.cameraSettings.invertX ? -1 : 1;
    const invY = this.cameraSettings.invertY ? -1 : 1;
    this.cameraOrbitYaw -= dx * 0.0075 * sens * invX;
    this.camYawOffset -= dx * 0.0075 * sens * invX;
    this.camPitch = THREE.MathUtils.clamp(
      this.camPitch + dy * 0.0055 * sens * invY,
      -0.55,
      0.95,
    );
    this.camManualTimer = 10.0;
  }

  public quickRotateCamera(angleRad: number): void {
    if (this.mode !== 'PLAYING') return;
    this.cameraOrbitYaw += angleRad;
    this.camYawOffset += angleRad;
    this.camManualTimer = 10.0;
  }

  public resetCameraBehind(): void {
    if (this.mode !== 'PLAYING') return;
    this.camYawOffset = 0;
    this.cameraOrbitYaw = this.inVehicle ? this.playerYaw + Math.PI : this.playerYaw + Math.PI;
    this.camPitch = 0.14;
    this.camManualTimer = 0;
  }

  public lookBehindCamera(): void {
    if (this.mode !== 'PLAYING') return;
    this.camYawOffset = this.camYawOffset === Math.PI ? 0 : Math.PI;
    this.cameraOrbitYaw = (this.cameraOrbitYaw + Math.PI) % (Math.PI * 2);
    this.camManualTimer = 8.0;
  }

  public setCameraSensitivity(sens: number): void {
    this.cameraSettings.sensitivity = THREE.MathUtils.clamp(sens, 0.2, 3.0);
    this.cameraSensitivity = this.cameraSettings.sensitivity;
  }

  public getCameraSensitivity(): number {
    return this.cameraSettings.sensitivity;
  }

  public getCameraSettings(): CameraSettings {
    return { ...this.cameraSettings };
  }

  public updateCameraSettings(patch: Partial<CameraSettings>): void {
    this.cameraSettings = { ...this.cameraSettings, ...patch };
    this.cameraSensitivity = this.cameraSettings.sensitivity;
    if (patch.distanceZoom !== undefined) {
      this.camZoom = patch.distanceZoom;
    }
  }

  public triggerInteract(): void {
    this.audio.unlock();
    // Direct delivery guard: clicking "Entregar" inside delivery zone ALWAYS delivers, never dismounts!
    if (
      this.activeOrder &&
      this.deliveryPhase === 'TO_CUSTOMER' &&
      Math.hypot(this.playerX - this.activeOrder.targetX, this.playerZ - this.activeOrder.targetZ) < 12.0
    ) {
      const vState = this.ownedVehicles[this.activeVehicleId];
      const totalCyl = vState.loadedCylinders + (this.carryingOnFoot ? 1 : 0);
      if (totalCyl >= this.activeOrder.cylindersRequired) {
        this.wasInVehicleBeforeAnim = this.inVehicle;
        this.inVehicle = false;
        this.speedMs = 0;
        this.deliveryPhase = 'UNLOADING_ANIM';
        this.animTimer = 0;
        this.audio.playCylinderClank();
        this.pushHudSnapshot();
        return;
      }
    }
    this.justPressedKeys.add('KeyE');
  }

  public triggerHorn(): void {
    this.audio.unlock();
    const spec = VEHICLE_SPECS[this.activeVehicleId];
    this.audio.playHorn(spec.isMoto);
    if (this.isMultiplayerSession) {
      this.mpManager?.sendHorn();
    }
    // Nearby traffic yields slightly when honked at
    this.trafficAgents.forEach((ag) => {
      if (Math.hypot(ag.x - this.playerX, ag.z - this.playerZ) < 24) {
        ag.speed *= 0.45;
      }
    });
    // Startle nearby pedestrians when honking!
    this.pedestrians.forEach((ped) => {
      if (Math.hypot(ped.x - this.playerX, ped.z - this.playerZ) < 20) {
        ped.state = 'startled';
        ped.startleTimer = 2.2;
      }
    });
  }

  public toggleVehicleMount(targetVehicleId?: VehicleTypeId): void {
    this.audio.unlock();
    if (this.deliveryPhase && this.deliveryPhase !== 'TO_DEPOT' && this.deliveryPhase !== 'TO_CUSTOMER') {
      return;
    }
    if (this.inVehicle) {
      const vState = this.ownedVehicles[this.activeVehicleId];
      // Dismount beside vehicle safely (avoiding solid colliders)
      this.inVehicle = false;
      this.speedMs = 0;
      const sideOffset = VEHICLE_SPECS[this.activeVehicleId].isMoto ? 1.45 : 1.95;
      const sideAngle = vState.yaw + Math.PI / 2;
      const candX = vState.x + Math.sin(sideAngle) * sideOffset;
      const candZ = vState.z + Math.cos(sideAngle) * sideOffset;
      const resolved = this.resolveWorldCollisions(candX, candZ, vState.yaw, 0, 0.44, true);
      this.playerX = resolved.x;
      this.playerZ = resolved.z;
      this.playerYaw = vState.yaw;
      this.camYawOffset = 0;
      if (!VEHICLE_SPECS[this.activeVehicleId].isMoto) {
        this.vehicleDoorOpenTimer = 1.15;
      }
      this.audio.setRadioSuspended(true);
      this.syncVehicleVisuals();
      this.pushHudSnapshot();
    } else {
      // Find requested vehicle or nearest owned vehicle within 4.6m
      let chosenId: VehicleTypeId | null = null;
      let bestDist = 4.6;
      for (const id of Object.keys(VEHICLE_SPECS) as VehicleTypeId[]) {
        if (!this.isVehicleOwned(id)) continue;
        if (targetVehicleId && id !== targetVehicleId) continue;
        const vs = this.ownedVehicles[id];
        const d = Math.hypot(this.playerX - vs.x, this.playerZ - vs.z);
        if (d <= bestDist) {
          bestDist = d;
          chosenId = id;
        }
      }

      if (chosenId) {
        const vState = this.ownedVehicles[chosenId];
        // If carrying cylinder on foot, load it onto chosen vehicle as we mount!
        if (this.carryingOnFoot) {
          const maxCap = this.getMaxCargoCapacity(chosenId);
          if (vState.loadedCylinders < maxCap) {
            vState.loadedCylinders++;
            this.carryingOnFoot = false;
            this.audio.playCylinderClank();
          }
        }
        this.activeVehicleId = chosenId;
        this.inVehicle = true;
        this.mountBlend = 0.0;
        if (!VEHICLE_SPECS[chosenId].isMoto) {
          this.vehicleDoorOpenTimer = 1.15;
        }
        this.playerX = vState.x;
        this.playerZ = vState.z;
        this.playerYaw = vState.yaw;
        this.camYawOffset = 0;
        this.syncVehicleVisuals();
        this.audio.setRadioSuspended(this.mode !== 'PLAYING');
        this.pushHudSnapshot();
      } else {
        this.callbacks.onToast({
          title: 'Veículo distante',
          detail: 'Aproxime-se da moto ou de um utilitário na garagem para embarcar.',
          tone: 'warning',
        });
      }
    }
  }

  // --- Orders & Missions ---

  private generateOrderPool(): DeliveryOrder[] {
    const orders: DeliveryOrder[] = [];
    const maxCap = this.getMaxCargoCapacity(this.activeVehicleId);
    const missionLabels: Record<MissionType, string> = {
      padrao: 'Entrega Residencial',
      urgente: 'Entrega Urgente',
      distante: 'Bairro Distante',
      viela: 'Rua Estreita / Viela',
      chuva: 'Entrega na Chuva',
      multiplos: 'Múltiplos Botijões',
      vip: 'Cliente VIP',
      restaurante: 'Reabastecimento Comercial',
      emergencia: 'Emergência Sem Gás',
    };

    if (this.realCityActive && this.realCityManager) {
      const realCustomers: {
        id: string;
        clientName: string;
        address: string;
        district: DistrictId;
        districtLabel?: string;
        dropX: number;
        dropZ: number;
      }[] = this.realCityManager.getCustomerHouses?.() ?? [];

      if (realCustomers.length >= 4) {
        const buildRealOrder = (
          house: (typeof realCustomers)[number],
          slotIndex: number,
          forcePadrao = false,
        ): DeliveryOrder => {
          const route = this.realCityManager.findGpsRoutePointsWithLength(
            this.playerX,
            this.playerZ,
            house.dropX,
            house.dropZ,
          );
          const distMeters = Math.max(
            40,
            Math.round(route.lengthMeters || Math.hypot(house.dropX - this.playerX, house.dropZ - this.playerZ)),
          );
          const mType: MissionType =
            forcePadrao || (slotIndex === 0 && this.company.totalDeliveriesCompleted === 0)
              ? 'padrao'
              : slotIndex === 2
                ? 'restaurante'
                : slotIndex === 4
                  ? 'urgente'
                  : 'padrao';
          let cylindersRequired = 1;
          if (mType === 'restaurante') {
            cylindersRequired = Math.min(Math.max(2, maxCap), 2 + Math.floor(Math.random() * 2));
          }
          const isUrgent = mType === 'urgente' || this.activeEvent === 'cliente_impaciente';
          const rainBonus = this.weather === 'chuva' ? 1.35 : 1.0;
          const lvMult = PROGRESSION_LEVELS[this.level - 1].rewardMultiplier;
          const basePerCyl = mType === 'restaurante' ? 52 : 42;
          const reward = Math.round(
            (cylindersRequired * basePerCyl + Math.round(distMeters * 0.14)) *
              (isUrgent ? 1.35 : 1.0) *
              rainBonus *
              lvMult,
          );
          const timeLimitSec = Math.round(Math.max(75, (distMeters / 8.5 + 56) * (isUrgent ? 0.8 : 1.18)));
          const paymentMethod: PaymentMethod = Math.random() > 0.42 ? 'dinheiro' : 'cartao';
          const distInfo = this.realCityManager.getDistrictAt?.(house.dropX, house.dropZ);
          const districtLabel = house.districtLabel || distInfo?.label || 'Barra Mansa';

          return {
            id: `ord_bm_${Date.now()}_${slotIndex}_${Math.floor(Math.random() * 999)}`,
            clientName: house.clientName,
            address: house.address,
            district: house.district || 'centro',
            districtName: districtLabel,
            missionType: mType,
            missionLabel: missionLabels[mType],
            productLabel:
              cylindersRequired === 1
                ? '1x Botijão P13 (13kg)'
                : `${cylindersRequired}x Botijões P13`,
            cylindersRequired,
            reward,
            xpReward: Math.round(45 + cylindersRequired * 22 + distMeters * 0.08),
            timeLimitSec,
            timeRemainingSec: timeLimitSec,
            paymentMethod,
            targetX: house.dropX,
            targetZ: house.dropZ,
            distanceMeters: distMeters,
            unlockLevel: 1,
            isNarrowAlley: false,
            crossesBridge: Boolean(route.crossesBridge),
          };
        };

        const pickedIndices = new Set<number>();
        for (let i = 0; i < 6; i++) {
          let idx = (i * 7 + Math.floor(Math.random() * realCustomers.length)) % realCustomers.length;
          let tries = 0;
          while (pickedIndices.has(idx) && tries++ < realCustomers.length) {
            idx = (idx + 1) % realCustomers.length;
          }
          pickedIndices.add(idx);
          orders.push(buildRealOrder(realCustomers[idx], i));
        }

        // Keep at least one nearby delivery (<= 380m) for crisp starter/local runs
        if (!orders.some((o) => o.distanceMeters <= 380)) {
          const nearbyCandidates = realCustomers
            .map((h) => ({
              h,
              d: Math.hypot(h.dropX - this.playerX, h.dropZ - this.playerZ),
            }))
            .filter((c) => c.d >= 60 && c.d <= 350)
            .sort((a, b) => a.d - b.d);
          if (nearbyCandidates.length > 0 && orders.length > 0) {
            const pick = nearbyCandidates[Math.floor(Math.random() * Math.min(5, nearbyCandidates.length))].h;
            const localOrd = buildRealOrder(pick, 0, true);
            if (localOrd.distanceMeters <= 440) {
              orders[0] = localOrd;
            }
          }
        }

        // Ensure at least one bridge-crossing delivery to Centro / across Rio Paraíba when bridges exist
        if ((this.realCityManager.cityModel?.bridgesCount ?? 0) > 0 && !orders.some((o) => o.crossesBridge)) {
          const farCustomers = realCustomers
            .map((h) => ({
              h,
              d: Math.hypot(h.dropX - this.playerX, h.dropZ - this.playerZ),
            }))
            .filter((c) => c.d >= 420 && c.d <= 1550)
            .sort((a, b) => a.d - b.d);
          for (let c = 0; c < Math.min(12, farCustomers.length); c++) {
            const probe = farCustomers[Math.floor((c / Math.min(12, farCustomers.length)) * farCustomers.length)].h;
            const ord = buildRealOrder(probe, orders.length - 1);
            if (ord.crossesBridge && ord.distanceMeters <= 1750) {
              orders[orders.length - 1] = ord;
              break;
            }
          }
        }

        orders.sort((a, b) => a.distanceMeters - b.distanceMeters);
        return orders;
      }
    }

    const unlockedHouses = CUSTOMER_HOUSES.filter((h) => {
      const reqLv =
        h.district === 'jardim'
          ? 4
          : h.district === 'industrial' || h.district === 'rodovia'
            ? 3
            : h.district === 'morro'
              ? 2
              : 1;
      return reqLv <= this.level;
    });

    const pool = unlockedHouses.length >= 4 ? unlockedHouses : CUSTOMER_HOUSES.slice(0, 6);

    for (let i = 0; i < 6; i++) {
      const house = pool[(i * 3 + Math.floor(Math.random() * pool.length)) % pool.length];
      const navRoute = this.navGraph.findPathPointsWithLength(
        this.playerX,
        this.playerZ,
        house.dropX,
        house.dropZ,
      );
      const distMeters = Math.max(
        25,
        Math.round(navRoute.lengthMeters || Math.hypot(house.dropX - this.playerX, house.dropZ - this.playerZ)),
      );
      const mType: MissionType =
        i === 0 && this.company.totalDeliveriesCompleted === 0
          ? 'padrao'
          : house.preferredMissionTypes[i % house.preferredMissionTypes.length];

      let cylindersRequired = 1;
      if (mType === 'multiplos' || mType === 'restaurante') {
        cylindersRequired = Math.min(Math.max(2, maxCap), 2 + Math.floor(Math.random() * 3));
      }

      const isUrgent = mType === 'urgente' || mType === 'emergencia' || this.activeEvent === 'cliente_impaciente';
      const isVip = mType === 'vip';
      const rainBonus = this.weather === 'chuva' ? 1.35 : 1.0;
      const lvMult = PROGRESSION_LEVELS[this.level - 1].rewardMultiplier;

      const basePerCyl = isVip ? 68 : mType === 'emergencia' ? 75 : mType === 'restaurante' ? 52 : 42;
      const distBonus = Math.round(distMeters * 0.14);
      const reward = Math.round(
        (cylindersRequired * basePerCyl + distBonus) *
          (isUrgent ? 1.35 : 1.0) *
          rainBonus *
          lvMult,
      );

      const timeLimitSec = Math.round(
        Math.max(65, (distMeters / 8.5 + 48) * (isUrgent ? 0.75 : 1.15)),
      );

      const paymentMethod: PaymentMethod = Math.random() > 0.42 ? 'dinheiro' : 'cartao';

      orders.push({
        id: `ord_${Date.now()}_${i}_${Math.floor(Math.random() * 999)}`,
        clientName: house.clientName,
        address: house.address,
        district: house.district,
        districtName: DISTRICT_NAMES[house.district],
        missionType: mType,
        missionLabel: missionLabels[mType],
        productLabel:
          cylindersRequired === 1
            ? '1x Botijão P13 (13kg)'
            : `${cylindersRequired}x Botijões P13`,
        cylindersRequired,
        reward,
        xpReward: Math.round(45 + cylindersRequired * 22 + distMeters * 0.08),
        timeLimitSec,
        timeRemainingSec: timeLimitSec,
        paymentMethod,
        targetX: house.dropX,
        targetZ: house.dropZ,
        distanceMeters: distMeters,
        unlockLevel: 1,
        isNarrowAlley: house.isNarrowAlley,
      });
    }
    return orders;
  }

  public refreshAvailableOrders(): void {
    const orders = this.generateOrderPool();
    if (this.isMultiplayerSession && this.mpManager) {
      void this.mpManager.refreshOrders(orders);
      return;
    }
    this.availableOrders = orders;
    this.pushHudSnapshot();
  }

  public acceptOrder(orderId: string, silent = false): void {
    this.audio.unlock();
    const found = this.availableOrders.find((o) => o.id === orderId);
    if (!found) return;

    if (this.isMultiplayerSession && this.mpManager) {
      void this.mpManager.claimOrder(orderId).then((res) => {
        if (!res.ok) {
          this.callbacks.onToast({
            title: 'Pedido indisponível',
            detail: res.error ?? 'Outro entregador pegou este pedido antes.',
            tone: 'warning',
          });
          return;
        }
        this.activateLocalOrderInstance(found, silent);
      });
      return;
    }

    this.activateLocalOrderInstance(found, silent);
  }

  private activateLocalOrderInstance(found: DeliveryOrder, silent = false): void {
    this.activeOrder = { ...found };
    this.activeOrderStartTime = performance.now() / 1000;
    this.activeOrderDistanceTraveled = 0;
    this.customWaypoint = null;
    this.availableOrders = this.availableOrders.filter((o) => o.id !== found.id);

    const vState = this.ownedVehicles[this.activeVehicleId];
    const totalCarried = vState.loadedCylinders + (this.carryingOnFoot ? 1 : 0);

    if (totalCarried >= found.cylindersRequired) {
      this.deliveryPhase = 'TO_CUSTOMER';
      if (!silent) {
        this.callbacks.onToast({
          title: `Pedido aceito: ${found.clientName}`,
          detail: `Você já tem botijões carregados! Siga para ${found.address}.`,
          tone: 'success',
        });
      }
    } else {
      this.deliveryPhase = 'TO_DEPOT';
      if (!silent) {
        this.callbacks.onToast({
          title: `Pedido aceito: ${found.clientName}`,
          detail: `Retire ${found.cylindersRequired} botijão(ões) no Depósito e entregue em ${found.districtName}.`,
          tone: 'info',
        });
      }
    }
    this.lastRouteKey = '';
    this.updateActiveWaypoint();
    this.pushHudSnapshot();
  }

  public cancelActiveOrder(): void {
    if (!this.activeOrder) return;
    const prevId = this.activeOrder.id;
    this.activeOrder = null;
    this.deliveryPhase = null;
    this.customerNpc.root.visible = false;
    if (this.activeGateHouseId) {
      const gh = this.world.customerGates.get(this.activeGateHouseId);
      if (gh) {
        gh.pivot.rotation.y = 0;
        gh.bellRing.scale.setScalar(1);
      }
      this.activeGateHouseId = null;
    }
    if (this.isMultiplayerSession && this.mpManager) {
      void this.mpManager.updateOrderPhase(prevId, 'available');
    }
    this.callbacks.onToast({
      title: 'Entrega cancelada',
      detail: 'Escolha um novo pedido no celular.',
      tone: 'warning',
    });
    this.pushHudSnapshot();
  }

  public setCustomWaypoint(x: number, z: number, label: string): void {
    this.customWaypoint = { x, z, label };
    this.pushHudSnapshot();
  }

  // --- Smartphone Company, Garage & Service Actions ---

  public buyWholesaleStock(qty: number): void {
    this.audio.unlock();
    const costPerUnit = 62;
    const space = this.company.maxStock - this.company.stockFull;
    const actualQty = Math.min(qty, space);
    if (actualQty <= 0) {
      this.callbacks.onToast({
        title: 'Estoque do depósito cheio',
        detail: 'Expanda o depósito na aba Empresa para armazenar mais botijões.',
        tone: 'warning',
      });
      return;
    }
    const totalCost = actualQty * costPerUnit;
    if (this.money < totalCost) {
      this.callbacks.onToast({
        title: 'Dinheiro insuficiente',
        detail: `Necessário R$ ${totalCost} para comprar ${actualQty} botijões.`,
        tone: 'danger',
      });
      return;
    }
    this.money -= totalCost;
    this.company.stockFull += actualQty;
    this.company.stockEmpty = Math.max(0, this.company.stockEmpty - actualQty);
    this.audio.playPayment(false);
    this.callbacks.onToast({
      title: `+${actualQty} Botijões no estoque`,
      detail: `Investimento de R$ ${totalCost} (R$ ${costPerUnit}/un).`,
      tone: 'success',
    });
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public upgradeDepot(): void {
    this.audio.unlock();
    const nextTier = DEPOT_UPGRADE_TIERS.find((t) => t.level === this.company.depotLevel + 1);
    if (!nextTier) return;
    if (this.money < nextTier.upgradeCost) {
      this.callbacks.onToast({
        title: 'Saldo insuficiente',
        detail: `Necessário R$ ${nextTier.upgradeCost} para expandir para ${nextTier.name}.`,
        tone: 'danger',
      });
      return;
    }
    this.money -= nextTier.upgradeCost;
    this.company.depotLevel = nextTier.level;
    this.company.maxStock = nextTier.maxStock;
    this.checkAchievements('depot');
    this.audio.playLevelUp();
    this.callbacks.onToast({
      title: `Depósito expandido: ${nextTier.name}`,
      detail: `Capacidade de estoque aumentada para ${nextTier.maxStock} botijões!`,
      tone: 'success',
    });
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public hireEmployee(empId: string): void {
    this.audio.unlock();
    if (this.level < 3) {
      this.callbacks.onToast({
        title: 'Nível 3 necessário',
        detail: 'Alcance o Nível 3 (Dono de Pequeno Depósito) para contratar entregadores.',
        tone: 'warning',
      });
      return;
    }
    const emp = this.company.employees.find((e) => e.id === empId);
    if (!emp || emp.hired) return;
    if (this.money < emp.hireCost) {
      this.callbacks.onToast({
        title: 'Saldo insuficiente',
        detail: `Contratação custa R$ ${emp.hireCost}.`,
        tone: 'danger',
      });
      return;
    }
    this.money -= emp.hireCost;
    emp.hired = true;
    this.checkAchievements('employee');
    this.audio.playPayment(true);
    this.callbacks.onToast({
      title: `${emp.name} contratado!`,
      detail: `Entregas automáticas gerando +R$ ${emp.dailyNetProfit}/ciclo.`,
      tone: 'success',
    });
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public buyBranch(branchId: string): void {
    this.audio.unlock();
    const br = this.company.branches.find((b) => b.id === branchId);
    if (!br || br.owned) return;
    if (this.money < br.price) {
      this.callbacks.onToast({
        title: 'Saldo insuficiente',
        detail: `A filial custa R$ ${br.price}.`,
        tone: 'danger',
      });
      return;
    }
    this.money -= br.price;
    br.owned = true;
    this.audio.playLevelUp();
    this.callbacks.onToast({
      title: `${br.name} adquirida!`,
      detail: `Novo ponto de retirada e +R$ ${br.dailyIncome}/ciclo de lucro passivo.`,
      tone: 'success',
    });
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public selectOrBuyVehicle(typeId: VehicleTypeId): void {
    this.audio.unlock();
    const spec = VEHICLE_SPECS[typeId];
    const vState = this.ownedVehicles[typeId];
    const isUnlocked = this.level >= spec.unlockLevel;

    if (!isUnlocked) {
      this.callbacks.onToast({
        title: `Requer Nível ${spec.unlockLevel}`,
        detail: `Suba de nível realizando entregas para desbloquear ${spec.name}.`,
        tone: 'warning',
      });
      return;
    }

    // Check if already owned (moto_simples is always owned; others owned if price === 0 or purchased)
    const alreadyOwned = this.isVehicleOwned(typeId);
    if (!alreadyOwned) {
      if (this.money < spec.price) {
        this.callbacks.onToast({
          title: 'Dinheiro insuficiente',
          detail: `${spec.name} custa R$ ${spec.price.toLocaleString('pt-BR')}.`,
          tone: 'danger',
        });
        return;
      }
      this.money -= spec.price;
      this.markVehicleOwned(typeId, true);
      this.checkAchievements('vehicle');
      this.audio.playLevelUp();
      this.callbacks.onToast({
        title: `Novo veículo: ${spec.name}!`,
        detail: `Capacidade para ${spec.cargoCapacity} botijões de gás.`,
        tone: 'success',
      });
    }

    // Keep previously active vehicle parked safely beside the summoned one instead of vanishing/overlapping
    const prevId = this.activeVehicleId;
    const prevState = this.ownedVehicles[prevId];
    if (prevId !== typeId) {
      const sideYaw = prevState.yaw + Math.PI / 2;
      const spawnX = prevState.x + Math.sin(sideYaw) * 3.4;
      const spawnZ = prevState.z + Math.cos(sideYaw) * 3.4;
      const resolved = this.resolveWorldCollisions(spawnX, spawnZ, prevState.yaw, 0, 1.35, true);
      vState.x = resolved.x;
      vState.z = resolved.z;
      vState.y = this.surfaceY(resolved.x, resolved.z);
      vState.yaw = prevState.yaw;
    }

    this.activeVehicleId = typeId;
    this.inVehicle = true;
    this.speedMs = 0;
    if (!spec.isMoto) {
      this.vehicleDoorOpenTimer = 1.15;
    }
    this.playerX = vState.x;
    this.playerZ = vState.z;
    this.playerYaw = vState.yaw;
    this.ensureVehicleMesh(typeId);
    this.syncVehicleVisuals();
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  private ownedSet = new Set<VehicleTypeId>(['moto_simples', 'picape_util', 'pickup_riacho', 'van_cafune']);

  private isVehicleOwned(typeId: VehicleTypeId): boolean {
    if (VEHICLE_SPECS[typeId].price === 0) return true;
    const v = this.ownedVehicles[typeId];
    return this.ownedSet.has(typeId) || v.engineLevel > 1 || v.cargoLevel > 1 || v.loadedCylinders > 0;
  }

  private markVehicleOwned(typeId: VehicleTypeId, owned: boolean): void {
    if (owned) this.ownedSet.add(typeId);
    else this.ownedSet.delete(typeId);
  }

  public sellVehicle(typeId: VehicleTypeId): void {
    this.audio.unlock();
    if (VEHICLE_SPECS[typeId].price === 0) {
      this.callbacks.onToast({
        title: 'Veículo inicial',
        detail: 'Os veículos iniciais da distribuidora não podem ser vendidos.',
        tone: 'warning',
      });
      return;
    }
    if (!this.isVehicleOwned(typeId)) return;

    const spec = VEHICLE_SPECS[typeId];
    const refund = Math.round(spec.price * 0.7);
    this.money += refund;
    this.markVehicleOwned(typeId, false);
    this.ownedVehicles[typeId].engineLevel = 1;
    this.ownedVehicles[typeId].cargoLevel = 1;

    if (this.activeVehicleId === typeId) {
      this.selectOrBuyVehicle('moto_simples');
    }
    this.audio.playPayment(false);
    this.callbacks.onToast({
      title: `Veículo vendido (+R$ ${refund})`,
      detail: `${spec.name} vendido por 70% do valor.`,
      tone: 'info',
    });
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public customizeVehicleColor(colorHex: number): void {
    this.audio.unlock();
    const cost = 120;
    const vState = this.ownedVehicles[this.activeVehicleId];
    if (vState.colorHex === colorHex) return;
    if (this.money < cost) {
      this.callbacks.onToast({
        title: 'Saldo insuficiente',
        detail: `Pintura personalizada custa R$ ${cost}.`,
        tone: 'danger',
      });
      return;
    }
    this.money -= cost;
    vState.colorHex = colorHex;
    this.vehicleGlbApplied.delete(this.activeVehicleId);
    this.tryAttachPlayerVehicleGlb(this.activeVehicleId, true);
    this.syncVehicleVisuals();
    this.audio.playPayment(true);
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public upgradeVehiclePart(part: 'engine' | 'cargo'): void {
    this.audio.unlock();
    const vState = this.ownedVehicles[this.activeVehicleId];
    const currentLv = part === 'engine' ? vState.engineLevel : vState.cargoLevel;
    if (currentLv >= 3) return;
    const cost = currentLv === 1 ? 650 : 1450;
    if (this.money < cost) {
      this.callbacks.onToast({
        title: 'Saldo insuficiente',
        detail: `Melhoria custa R$ ${cost}.`,
        tone: 'danger',
      });
      return;
    }
    this.money -= cost;
    if (part === 'engine') vState.engineLevel++;
    else vState.cargoLevel++;
    this.totalMechanicalUpgrades++;
    this.checkAchievements('upgrade');
    this.audio.playLevelUp();
    this.callbacks.onToast({
      title: part === 'engine' ? 'Motor Tunado!' : 'Bagageiro Ampliado!',
      detail:
        part === 'engine'
          ? 'Velocidade máxima e aceleração aumentadas em +12%.'
          : 'Capacidade de botijões aumentada em +1 unidade.',
      tone: 'success',
    });
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public refuelActiveVehicle(roadside = false): void {
    this.audio.unlock();
    const vState = this.ownedVehicles[this.activeVehicleId];
    const missing = Math.max(0, 100 - vState.fuel);
    if (missing < 2) {
      this.callbacks.onToast({
        title: 'Tanque cheio',
        detail: 'Seu veículo já está com 100% de combustível.',
        tone: 'info',
      });
      return;
    }
    const cost = Math.max(15, Math.round(missing * (roadside ? 1.4 : 0.75)));
    if (this.money < cost) {
      this.callbacks.onToast({
        title: 'Saldo insuficiente',
        detail: `Abastecimento custa R$ ${cost}.`,
        tone: 'danger',
      });
      return;
    }
    this.money -= cost;
    vState.fuel = 100;
    this.audio.playPayment(true);
    this.callbacks.onToast({
      title: 'Veículo abastecido (100%)',
      detail: `Pago R$ ${cost} no combustível.`,
      tone: 'success',
    });
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  public repairActiveVehicle(mobileService = false): void {
    this.audio.unlock();
    const vState = this.ownedVehicles[this.activeVehicleId];
    const missing = Math.max(0, 100 - vState.health);
    if (missing < 2) {
      this.callbacks.onToast({
        title: 'Veículo em perfeito estado',
        detail: 'Lataria e mecânica já estão em 100%.',
        tone: 'info',
      });
      return;
    }
    const cost = Math.max(25, Math.round(missing * (mobileService ? 2.2 : 1.3)));
    if (this.money < cost) {
      this.callbacks.onToast({
        title: 'Saldo insuficiente',
        detail: `Manutenção custa R$ ${cost}.`,
        tone: 'danger',
      });
      return;
    }
    this.money -= cost;
    vState.health = 100;
    vState.damage = {
      frontDentZ: 0,
      frontDentY: 0,
      twistAngleY: 0,
      forkBendAngle: 0,
      mirrorDroopLeft: 0,
      mirrorDroopRight: 0,
      headlightBroken: false,
    };
    this.syncVehicleVisuals();
    this.audio.playCylinderClank();
    this.callbacks.onToast({
      title: 'Manutenção concluída (100%)',
      detail: `Reparo realizado por R$ ${cost}.`,
      tone: 'success',
    });
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  // --- Input & Event Listeners ---

  private onKeyDown = (e: KeyboardEvent) => {
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(
        e.code,
      )
    ) {
      e.preventDefault();
    }
    this.audio.unlock();
    if (!this.heldKeys.has(e.code)) {
      this.justPressedKeys.add(e.code);
    }
    this.heldKeys.add(e.code);

    if (e.code === 'Escape') {
      if (this.mode === 'PLAYING') this.setMode('PAUSED');
      else if (this.mode === 'PAUSED') this.setMode('PLAYING');
    } else if (e.code === 'Enter' && this.mode === 'TITLE_MENU') {
      this.setMode('PLAYING');
    } else if (this.mode === 'PLAYING') {
      if (e.code === 'KeyH') this.triggerHorn();
      if (e.code === 'KeyC') this.cycleCameraMode();
      if (this.inVehicle && (e.code === 'KeyR' || e.code === 'BracketRight')) {
        this.cycleRadioStation(1);
      }
      if (this.inVehicle && e.code === 'BracketLeft') {
        this.cycleRadioStation(-1);
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
  };

  private onBlur = () => {
    this.heldKeys.clear();
    this.touchThrottle = false;
    this.touchBrake = false;
    this.touchHandbrake = false;
  };

  private onPointerDown = (e: PointerEvent) => {
    if (e.target !== this.renderer.domElement) return;
    this.audio.unlock();
    this.isPointerDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isPointerDragging || this.mode !== 'PLAYING') return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.rotateCamera(dx, dy);
  };

  private onPointerUp = () => {
    this.isPointerDragging = false;
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onWheel = (e: WheelEvent) => {
    if (this.mode !== 'PLAYING') return;
    this.camZoom = THREE.MathUtils.clamp(this.camZoom + e.deltaY * 0.0008, 0.65, 1.65);
  };

  private onResize = () => {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.isMobileViewport = this.detectMobileViewport();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.applyTargetPixelRatio(width, height);
    this.syncRealCityLodAndFog();
    if (this.isSoftwareGl) {
      window.clearTimeout(this.frameId);
      this.frameId = window.setTimeout(this.tick, 60);
    }
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenu);
    this.renderer.domElement.addEventListener('wheel', this.onWheel, { passive: true });
  }

  // --- Main Simulation Tick ---

  private tick = () => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTickTime) / 1000);
    this.lastTickTime = now;
    const dt = Math.min(rawDt, 0.05);

    if (this.mode === 'TITLE_MENU') {
      this.updateTitleShowcase(dt);
    } else if (this.mode === 'PLAYING') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.stepSimulation(dt);
      }
    }

    if (this.composer && !this.bypassPostProcess) {
      this.composer.render();
    } else {
      this.renderer.info.reset();
      this.renderer.render(this.scene, this.camera);
      this.lastSceneDrawCalls = this.renderer.info.render.calls;
      this.lastSceneTriangles = this.renderer.info.render.triangles;
    }
    this.justPressedKeys.clear();

    // 3-Second Rolling Average FPS & Adaptive Quality Monitor (engages automatically on FPS < 25)
    this.frameTimeSum += rawDt;
    this.frameTimeCount++;
    this.perfWindowTime += rawDt;
    this.perfWindowFrames++;
    if (this.perfWindowTime >= 3.0 && this.perfWindowFrames > 0) {
      const avgFps = Math.round(this.perfWindowFrames / Math.max(0.1, this.perfWindowTime));
      this.currentFps = avgFps;
      this.frameTimeSum = 0;
      this.frameTimeCount = 0;
      this.perfWindowTime = 0;
      this.perfWindowFrames = 0;

      if (!this.isSoftwareGl) {
        if (avgFps < 25) {
          this.lowPerfStreak++;
          this.highPerfStreak = 0;
          let changed = false;

          if (!this.bypassPostProcess) {
            this.bypassPostProcess = true;
            changed = true;
          }

          if (this.graphicsSettings.preset === 'auto') {
            const nextTier: Exclude<GraphicsPreset, 'auto'> =
              avgFps < 22 || this.autoTier === 'medium' || this.lowPerfStreak >= 2
                ? 'low'
                : 'medium';
            if (this.autoTier !== nextTier) {
              this.autoTier = nextTier;
              changed = true;
            }
          } else if (avgFps < 22 || this.lowPerfStreak >= 2) {
            if (!this.adaptiveForcedLow) {
              this.adaptiveForcedLow = true;
              changed = true;
            }
          }

          this.adaptiveQualityScale = Math.max(0.45, this.adaptiveQualityScale - 0.25);
          this.world.particles.setQualityScale(this.adaptiveQualityScale);

          if (changed || this.autoTier === 'low' || this.adaptiveForcedLow) {
            this.applyGraphicsSettings(false);
            this.syncRealCityLodAndFog();
            this.lastQualityAdjustTime = now;
            if (changed) {
              const p = this.getRealCityLodParams();
              console.log(
                `[Perf] Qualidade adaptativa -> ${this.getQualityModeLabel()} (FPS=${avgFps}/3s, Raio=${p.chunkRadius}m)`,
              );
            }
          }
        } else if (avgFps >= 25 && avgFps < 31) {
          this.lowPerfStreak = 0;
          this.highPerfStreak = 0;
          if (this.graphicsSettings.preset === 'auto' && this.autoTier === 'high') {
            this.autoTier = 'medium';
            this.applyGraphicsSettings(false);
            this.syncRealCityLodAndFog();
            this.lastQualityAdjustTime = now;
          }
        } else if (avgFps > 48) {
          this.lowPerfStreak = 0;
          this.highPerfStreak++;
          if (this.highPerfStreak >= 2 && now - this.lastQualityAdjustTime > 6000) {
            this.highPerfStreak = 0;
            let upgraded = false;
            if (this.adaptiveForcedLow) {
              this.adaptiveForcedLow = false;
              upgraded = true;
            } else if (this.graphicsSettings.preset === 'auto') {
              if (this.autoTier === 'low') {
                this.autoTier = 'medium';
                upgraded = true;
              } else if (this.autoTier === 'medium' && avgFps > 55) {
                this.autoTier = 'high';
                upgraded = true;
              }
            }
            if (upgraded) {
              this.adaptiveQualityScale = Math.min(1.0, this.adaptiveQualityScale + 0.15);
              this.world.particles.setQualityScale(this.adaptiveQualityScale);
              this.bypassPostProcess = false;
              this.applyGraphicsSettings(false);
              this.syncRealCityLodAndFog();
              this.lastQualityAdjustTime = now;
            }
          }
        } else {
          this.lowPerfStreak = 0;
          this.highPerfStreak = 0;
        }
      }
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    gl.flush();
    this.frameId = window.setTimeout(cb, 220);
  }

  private updateTitleShowcase(dt: number): void {
    this.titleOrbitAngle += dt * 0.14;
    const vState = this.ownedVehicles[this.activeVehicleId];
    const vInst = this.ensureVehicleMesh(this.activeVehicleId);
    const gy = this.surfaceY(vState.x, vState.z);
    vInst.root.position.set(vState.x, gy, vState.z);
    vInst.root.rotation.set(0, vState.yaw, 0);
    vInst.chassisGroup.position.set(0, 0, 0);
    vInst.chassisGroup.rotation.set(0, 0, 0);

    const idleSteer = Math.sin(this.titleOrbitAngle * 0.7) * 0.14;
    if (vInst.frontForkGroup) {
      vInst.frontForkGroup.rotation.y = idleSteer * 0.44;
    }

    // Pose rider seated on vehicle
    this.poseCharacterInVehicle(vInst, idleSteer, dt || 0.016);

    // Road-aligned showcase camera looking cleanly down the unobstructed forward road axis
    const sway = Math.sin(this.titleOrbitAngle) * 0.14;
    const camYaw = vState.yaw + Math.PI + (this.realCityActive ? sway : 0.42 + sway);
    const camDist = this.realCityActive ? 8.2 : 9.5;
    _camDesired.set(
      vState.x + Math.sin(camYaw) * camDist,
      gy + (this.realCityActive ? 3.2 : 3.8),
      vState.z + Math.cos(camYaw) * camDist,
    );
    this.clampCameraToWorld(vState.x, gy + 1.5, vState.z, _camDesired);
    this.camera.position.copy(_camDesired);
    this.camera.lookAt(
      vState.x + Math.sin(vState.yaw) * (this.realCityActive ? 8.0 : 2.2),
      gy + 1.35,
      vState.z + Math.cos(vState.yaw) * (this.realCityActive ? 8.0 : 2.2),
    );

    if (this.realCityActive) {
      this.syncRealCityLodAndFog(vState.x, vState.z);
    }
    this.processPendingKitSwaps(6);
    this.updateKitDistanceLod(dt);
    this.updateTraffic(dt);
    this.updatePedestrians(dt);
    this.updateDayNightAndWeather(dt * 0.25);
  }

  private stepSimulation(dt: number): void {
    // 1. Day/Night, Weather & Random Events
    this.updateDayNightAndWeather(dt);
    this.updateRandomEvents(dt);
    this.updateCompanyEconomy(dt);

    // 2. Active Delivery Timer
    if (this.activeOrder) {
      this.activeOrder.timeRemainingSec = Math.max(
        0,
        this.activeOrder.timeRemainingSec - dt,
      );
    }

    const mpLocked =
      this.isMultiplayerSession &&
      Boolean(
        this.mpState?.room &&
          (this.mpState.room.status === 'countdown' ||
            this.mpState.room.status === 'finished'),
      );

    // 3. Delivery & Loading 3D Choreography Animations
    if (mpLocked) {
      this.speedMs = 0;
      const vInst = this.ensureVehicleMesh(this.activeVehicleId);
      const gy = this.surfaceY(this.playerX, this.playerZ);
      vInst.root.position.set(this.playerX, gy, this.playerZ);
      vInst.root.rotation.set(0, this.playerYaw, 0);
      if (this.inVehicle) {
        this.poseCharacterInVehicle(vInst, 0, dt);
      }
    } else if (
      this.deliveryPhase === 'LOADING_ANIM' ||
      this.deliveryPhase === 'UNLOADING_ANIM' ||
      this.deliveryPhase === 'RINGING_ANIM' ||
      this.deliveryPhase === 'PAYING_ANIM'
    ) {
      this.updateDeliveryAnimation(dt);
    } else {
      // 4. Normal Player Movement (Vehicle or On-Foot)
      if (this.inVehicle) {
        this.updateVehiclePhysics(dt);
      } else {
        this.updateOnFootPhysics(dt);
        if (this.vehicleDoorOpenTimer > 0) {
          this.vehicleDoorOpenTimer = Math.max(0, this.vehicleDoorOpenTimer - dt);
          const vInst = this.vehicleMeshes[this.activeVehicleId];
          const openAmt =
            this.vehicleDoorOpenTimer > 0
              ? Math.sin(Math.min(1, this.vehicleDoorOpenTimer / 1.15) * Math.PI) * 0.85
              : 0;
          vInst?.glbDoorsL?.forEach((dl) => {
            dl.rotation.y = -openAmt;
          });
        }
      }
      this.checkInteractions();
    }

    // 5. Traffic, Pedestrians, Vehicle Radio, Courier GLB Animation & Particles
    if (this.courierMixer) {
      const desiredClip =
        this.deliveryPhase === 'UNLOADING_ANIM' || this.deliveryPhase === 'PAYING_ANIM'
          ? 'entregar'
          : this.inVehicle
            ? 'dirigir'
            : this.carryingOnFoot
              ? 'carregar'
              : Math.hypot(
                    this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')
                      ? 1
                      : this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')
                        ? -1
                        : this.touchJoyX,
                    this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')
                      ? 1
                      : this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')
                        ? -1
                        : this.touchJoyY,
                  ) > 0.1
                ? 'andar'
                : 'idle';
      this.playCourierClip(desiredClip);
      this.courierMixer.update(dt);
    }
    if (this.realCityActive) {
      this.syncRealCityLodAndFog(this.playerX, this.playerZ);
      this.updateSpareVehicleVisibility();
    }
    this.processPendingKitSwaps(6);
    this.updateKitDistanceLod(dt);
    this.updateTraffic(dt);
    this.updatePedestrians(dt);
    this.updateRadioSimulation(dt);

    // 6. Multiplayer Remote Players Smooth Interpolation & Local Transform Broadcast
    if (this.isMultiplayerSession && this.remotePlayersRenderer && this.mpManager) {
      const isNightNow = this.currentNightFactor > 0.35 || this.weather === 'chuva';
      const maxVisible =
        this.isSoftwareGl || this.graphicsSettings.preset === 'low' || this.autoTier === 'low' ? 5 : 8;
      this.remotePlayersRenderer.update(dt, this.playerX, this.playerZ, isNightNow, maxVisible);

      const curRoom = this.mpState?.room;
      const canMove = !curRoom || curRoom.status === 'playing';
      const activeVel = this.ownedVehicles[this.activeVehicleId];
      const vx = canMove && this.inVehicle ? Math.sin(activeVel.yaw) * this.speedMs : 0;
      const vz = canMove && this.inVehicle ? Math.cos(activeVel.yaw) * this.speedMs : 0;
      this.mpManager.pushLocalTransform(
        {
          x: this.playerX,
          y: this.surfaceY(this.playerX, this.playerZ),
          z: this.playerZ,
          yaw: this.playerYaw,
          vx,
          vz,
          speedKmh: this.inVehicle ? Math.round(Math.abs(this.speedMs) * 3.6) : 0,
          steerAngle: this.steerAngle,
          inVehicle: this.inVehicle,
          carryingOnFoot: this.carryingOnFoot,
          loadedCylinders: activeVel.loadedCylinders,
          vehicleId: this.activeVehicleId,
          colorHex: this.mpState?.profile.colorHex ?? activeVel.colorHex,
          hornAt: 0,
          emoteId: null,
          emoteAt: 0,
        },
        this.currentFps,
      );

      // Host keeps shared order pool topped up
      if (
        curRoom &&
        curRoom.status === 'playing' &&
        curRoom.hostId === this.mpManager.getLocalPlayerId()
      ) {
        const availCount = Object.values(curRoom.orders).filter((o) => o.status === 'available').length;
        const nowMs = performance.now();
        if (availCount < 3 && nowMs - this.lastMpSeedAttempt > 2500) {
          this.lastMpSeedAttempt = nowMs;
          void this.mpManager.refreshOrders(this.generateOrderPool());
        }
      }
    }

    // Dynamic vehicle exhaust smoke puffs & wheel dirt dust
    const activeV = this.ownedVehicles[this.activeVehicleId];
    if (this.inVehicle && activeV && activeV.fuel > 0) {
      const spec = VEHICLE_SPECS[this.activeVehicleId];
      const isThrottling =
        this.touchThrottle ||
        this.heldKeys.has('KeyW') ||
        this.heldKeys.has('ArrowUp') ||
        Math.abs(this.speedMs) > 1.2;

      this.exhaustTimer += dt;
      const exhInterval = isThrottling ? 0.055 : 0.22;
      if (this.exhaustTimer >= exhInterval) {
        this.exhaustTimer = 0;
        const fx = Math.sin(activeV.yaw);
        const fz = Math.cos(activeV.yaw);
        const rx = Math.cos(activeV.yaw);
        const rz = -Math.sin(activeV.yaw);
        const lx = spec.isMoto
          ? 0.22
          : this.activeVehicleId === 'fiorino'
            ? -0.65
            : this.activeVehicleId === 'kombi'
              ? -0.72
              : 0.85;
        const lz = spec.isMoto
          ? -0.65
          : this.activeVehicleId === 'fiorino'
            ? -1.82
            : this.activeVehicleId === 'kombi'
              ? -1.95
              : -1.5;
        const ly = spec.isMoto ? 0.35 : 0.3;
        const exhX = activeV.x + rx * lx + fx * lz;
        const exhZ = activeV.z + rz * lx + fz * lz;
        const exhY = activeV.y + ly;
        const driftVx = -fx * (Math.abs(this.speedMs) * 0.45 + 1.2);
        const driftVz = -fz * (Math.abs(this.speedMs) * 0.45 + 1.2);
        this.world.spawnExhaustPuff(exhX, exhY, exhZ, driftVx, driftVz, isThrottling);
      }

      // Wheel dirt dust kickup on dirt roads or off-road terrain
      const speedKmh = Math.abs(this.speedMs) * 3.6;
      const surface = getSurfaceAt(activeV.x, activeV.z);
      if ((surface === 'dirt' || surface === 'terrain') && speedKmh > 7) {
        this.wheelDustTimer += dt;
        const dustInterval = THREE.MathUtils.clamp(
          0.18 - (speedKmh / 70) * 0.12,
          0.035,
          0.18,
        );
        if (this.wheelDustTimer >= dustInterval) {
          this.wheelDustTimer = 0;
          const fx = Math.sin(activeV.yaw);
          const fz = Math.cos(activeV.yaw);
          const rx = Math.cos(activeV.yaw);
          const rz = -Math.sin(activeV.yaw);
          const rearZ = spec.isMoto ? -0.55 : -spec.length * 0.38;
          const rearHalfW = spec.isMoto ? 0 : spec.width * 0.42;
          const intensity = Math.min(1.0, speedKmh / 45);

          const w1X = activeV.x - rx * rearHalfW + fx * rearZ;
          const w1Z = activeV.z - rz * rearHalfW + fz * rearZ;
          const w1Y = this.surfaceY(w1X, w1Z) + 0.06;
          this.world.spawnDustPuff(w1X, w1Y, w1Z, -fx * 1.5, -fz * 1.5, intensity);

          if (!spec.isMoto) {
            const w2X = activeV.x + rx * rearHalfW + fx * rearZ;
            const w2Z = activeV.z + rz * rearHalfW + fz * rearZ;
            const w2Y = this.surfaceY(w2X, w2Z) + 0.06;
            this.world.spawnDustPuff(w2X, w2Y, w2Z, -fx * 1.5, -fz * 1.5, intensity);
          }
        }
      }
    }

    // Billowing radiator/engine smoke when active vehicle health is severely damaged (< 35%)
    if (activeV && activeV.health < 35) {
      this.engineSmokeTimer += dt;
      const smokeInterval = activeV.health < 20 ? 0.08 : 0.16;
      if (this.engineSmokeTimer >= smokeInterval) {
        this.engineSmokeTimer = 0;
        const spec = VEHICLE_SPECS[this.activeVehicleId];
        const fx = Math.sin(activeV.yaw);
        const fz = Math.cos(activeV.yaw);
        const engineDist = spec.isMoto ? 0.35 : 1.45;
        const engineX = activeV.x + fx * engineDist + (Math.random() - 0.5) * 0.22;
        const engineZ = activeV.z + fz * engineDist + (Math.random() - 0.5) * 0.22;
        const engineY = activeV.y + (spec.isMoto ? 0.65 : 0.88);
        const smokeColor = activeV.health < 20 ? 0x1f2937 : 0x64748b;
        this.world.spawnBurstParticles(engineX, engineY, engineZ, smokeColor, 2);
      }
    }

    this.world.updateParticles(dt);

    // 6. GPS Waypoint & 3D Beacon
    this.updateActiveWaypoint();

    // 7. Smooth Damped Third-Person Camera
    this.updateFollowCamera(dt);

    // 8. Periodic HUD sync & Autosave
    this.hudSyncTimer += dt;
    if (this.hudSyncTimer >= 0.08) {
      this.hudSyncTimer = 0;
      this.pushHudSnapshot();
    }

    this.saveTimer += dt;
    if (this.saveTimer >= 5.0) {
      this.saveTimer = 0;
      this.saveToStorage();
    }
  }

  private updateVehiclePhysics(dt: number): void {
    const spec = VEHICLE_SPECS[this.activeVehicleId];
    const vState = this.ownedVehicles[this.activeVehicleId];
    const vInst = this.ensureVehicleMesh(this.activeVehicleId);

    // Gather throttle, brake, steering from keyboard + virtual touch
    let forwardInput =
      (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') || this.touchThrottle ? 1 : 0) -
      (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown') || this.touchBrake ? 1 : 0);

    let steerInput =
      (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft') ? 1 : 0) -
      (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight') ? 1 : 0) -
      this.touchJoyX;

    let handbrake = this.heldKeys.has('Space') || this.touchHandbrake;
    const boost = this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');

    // Preview-only QA autopilot (?autopilot=1, strictly disabled on *.web.app / *.firebaseapp.com)
    const manualInput = forwardInput !== 0 || Math.abs(steerInput) > 0.05 || handbrake;
    if (this.autopilotActive && !manualInput && this.mode === 'PLAYING') {
      const st = this.autopilotStats;
      if (!st.started) {
        st.started = true;
        st.startTime = performance.now() / 1000;
        st.lastPosX = vState.x;
        st.lastPosZ = vState.z;
        console.log('[Autopilot] Iniciado em', this.getActiveStreetName(vState.x, vState.z));
      }

      if (st.depotLoadCooldown > 0) st.depotLoadCooldown -= dt;

      if (!this.activeOrder && this.availableOrders.length > 0 && !st.finished && !st.failed) {
        const bridgeOrd = this.availableOrders.find((o) => o.crossesBridge && o.distanceMeters <= 1650);
        const shortOrd =
          bridgeOrd ??
          this.availableOrders.find((o) => o.distanceMeters <= 420) ??
          this.availableOrders[0];
        this.acceptOrder(shortOrd.id, true);
        console.log(
          `[Autopilot] Pedido aceito automaticamente (${shortOrd.distanceMeters}m, ponte=${shortOrd.crossesBridge ? 'SIM' : 'NÃO'}):`,
          shortOrd.address,
        );
      }

      if (this.deliveryPhase === 'TO_DEPOT' && st.depotLoadCooldown <= 0 && !st.failed) {
        const dp = this.getActiveDepotMarkerPos();
        if (Math.hypot(dp.x - vState.x, dp.z - vState.z) <= 8.0) {
          this.triggerInteract();
          st.depotLoadCooldown = 1.5;
          console.log('[Autopilot] Carregando no depósito.');
        }
      }

      const curStreet = this.getActiveStreetName(vState.x, vState.z);
      if (curStreet) st.streets.add(curStreet);
      if (this.realCityActive && this.realCityManager?.roadGraph?.isPointOnBridge?.(vState.x, vState.z)) {
        st.crossedBridge = true;
      }
      if (this.currentFps > 1 && this.currentFps < 240) {
        st.fpsSum += this.currentFps;
        st.fpsSamples++;
        if (this.currentFps < st.fpsMin) st.fpsMin = this.currentFps;
      }

      // Hard safety check: if vehicle ever penetrates a real building polygon, STOP immediately and fail loudly
      const insideBuilding =
        this.realCityActive &&
        Boolean(this.realCityManager?.getCollisionSystem?.()?.checkCircle?.(vState.x, vState.z, 0.3));
      if (!st.failed && insideBuilding) {
        st.failed = true;
        this.speedMs = 0;
        const avgFps = st.fpsSamples > 0 ? Math.round(st.fpsSum / st.fpsSamples) : this.currentFps;
        console.error(
          `[Autopilot] FALHA: veículo dentro de prédio em (${vState.x.toFixed(1)}, ${vState.z.toFixed(1)}) rua="${curStreet}" ponte=${st.crossedBridge ? 'SIM' : 'NÃO'} | streets=[${Array.from(st.streets).join(', ')}] collisions=${st.collisions} avgFps=${avgFps} minFps=${st.fpsMin === 999 ? avgFps : st.fpsMin}`,
        );
      }

      if (st.failed) {
        forwardInput = 0;
        steerInput = 0;
        handbrake = true;
        this.speedMs = 0;
      } else {
        st.lastLogTimer += dt;
        if (st.lastLogTimer >= 5.0) {
          st.lastLogTimer = 0;
          const avgFps = st.fpsSamples > 0 ? Math.round(st.fpsSum / st.fpsSamples) : this.currentFps;
          console.log(
            `[Autopilot] streets=${st.streets.size} ponte=${st.crossedBridge ? 'SIM' : 'NÃO'} collisions=${st.collisions} stuck=${st.stuckEvents} avgFps=${avgFps} minFps=${st.fpsMin === 999 ? avgFps : st.fpsMin} rem=${Math.round(this.trimmedRouteLengthMeters)}m street="${curStreet}"`,
          );
        }

        const routeToFollow = this.trimmedRoutePoints.length >= 2 ? this.trimmedRoutePoints : this.lastRoutePoints;
        if (routeToFollow.length >= 2 && (this.activeOrder || this.customWaypoint)) {
          const targetPt = routeToFollow[routeToFollow.length - 1];
          const distGoal = Math.hypot(targetPt[0] - vState.x, targetPt[1] - vState.z);

          // Stuck watchdog (> 3s within 1.2m while not arrived)
          if (distGoal > 6.5 && st.recoverTimer <= 0) {
            if (Math.hypot(vState.x - st.lastPosX, vState.z - st.lastPosZ) < 1.2) {
              st.stuckTimer += dt;
              if (st.stuckTimer >= 3.0) {
                st.stuckTimer = 0;
                st.stuckEvents++;
                if (st.stuckEvents >= 4) {
                  st.failed = true;
                  this.speedMs = 0;
                  forwardInput = 0;
                  steerInput = 0;
                  handbrake = true;
                  const avgFps = st.fpsSamples > 0 ? Math.round(st.fpsSum / st.fpsSamples) : this.currentFps;
                  console.error(
                    `[Autopilot] FALHA: travado após ${st.stuckEvents} tentativas em (${vState.x.toFixed(1)}, ${vState.z.toFixed(1)}) rua="${curStreet}" ponte=${st.crossedBridge ? 'SIM' : 'NÃO'} | streets=[${Array.from(st.streets).join(', ')}] collisions=${st.collisions} avgFps=${avgFps} minFps=${st.fpsMin === 999 ? avgFps : st.fpsMin}`,
                  );
                } else {
                  if (st.stuckEvents >= 2 && this.realCityActive && this.realCityManager?.snapToNearestRoad) {
                    const snapped = this.realCityManager.snapToNearestRoad(vState.x, vState.z);
                    if (snapped) {
                      vState.x = snapped.x;
                      vState.z = snapped.z;
                      vState.y = this.surfaceY(snapped.x, snapped.z);
                      vState.yaw = snapped.yaw;
                      this.playerX = snapped.x;
                      this.playerZ = snapped.z;
                    }
                  }
                  st.recoverTimer = 1.75;
                  st.recoverSign = st.stuckEvents % 2 === 0 ? 1 : -1;
                  this.lastRouteKey = '';
                  console.warn(`[Autopilot] STUCK #${st.stuckEvents} em "${curStreet}" — manobra de ré e replanejamento.`);
                }
              }
            } else {
              st.stuckTimer = 0;
              st.lastPosX = vState.x;
              st.lastPosZ = vState.z;
            }
          }

          if (!st.failed) {
            if (st.recoverTimer > 0) {
              st.recoverTimer -= dt;
              forwardInput = -1;
              steerInput = st.recoverSign * 0.95;
            } else if (distGoal <= 6.5) {
              forwardInput = 0;
              steerInput = 0;
              handbrake = true;
              this.speedMs = 0;
              if (!st.finished && this.deliveryPhase === 'TO_CUSTOMER' && this.activeOrder) {
                const totalCyl = vState.loadedCylinders + (this.carryingOnFoot ? 1 : 0);
                if (totalCyl >= this.activeOrder.cylindersRequired) {
                  console.log(`[Autopilot] Chegou em "${curStreet}" (${distGoal.toFixed(1)}m) — concluindo entrega automaticamente.`);
                  this.triggerInteract();
                }
              }
            } else {
              // Look ahead ~10.5m along forward-trimmed route polyline
              let lookPt = routeToFollow[Math.min(routeToFollow.length - 1, 1)];
              let accum = 0;
              for (let i = 0; i < routeToFollow.length - 1; i++) {
                const a = routeToFollow[i];
                const b = routeToFollow[i + 1];
                accum += Math.hypot(b[0] - a[0], b[1] - a[1]);
                lookPt = b;
                if (accum >= 10.5) break;
              }
              const desiredYaw = Math.atan2(lookPt[0] - vState.x, lookPt[1] - vState.z);
              let diff = desiredYaw - vState.yaw;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;

              steerInput = THREE.MathUtils.clamp(diff * 1.45, -1, 1);

              // Obstacle whisker check: avoid clipping building corners or water banks
              let obstacleSlow = 1.0;
              if (this.realCityActive && this.realCityManager) {
                const colSys = this.realCityManager.getCollisionSystem?.();
                const isHazardAt = (wx: number, wz: number) =>
                  Boolean(colSys?.checkCircle?.(wx, wz, 1.35)) ||
                  Boolean(this.realCityManager?.isInsideRiverWater?.(wx, wz));
                const fHit =
                  isHazardAt(vState.x + Math.sin(vState.yaw) * 4.5, vState.z + Math.cos(vState.yaw) * 4.5) ||
                  isHazardAt(vState.x + Math.sin(vState.yaw) * 7.8, vState.z + Math.cos(vState.yaw) * 7.8);
                if (fHit) {
                  const lHit = isHazardAt(
                    vState.x + Math.sin(vState.yaw + 0.48) * 5.8,
                    vState.z + Math.cos(vState.yaw + 0.48) * 5.8,
                  );
                  const rHit = isHazardAt(
                    vState.x + Math.sin(vState.yaw - 0.48) * 5.8,
                    vState.z + Math.cos(vState.yaw - 0.48) * 5.8,
                  );
                  if (!lHit && rHit) steerInput = THREE.MathUtils.clamp(steerInput + 0.85, -1, 1);
                  else if (lHit && !rHit) steerInput = THREE.MathUtils.clamp(steerInput - 0.85, -1, 1);
                  else steerInput = diff >= 0 ? 0.9 : -0.9;
                  obstacleSlow = 0.48;
                }
              }

              const turnFactor = Math.abs(diff) > 0.75 ? 0.45 : Math.abs(diff) > 0.35 ? 0.74 : 1.0;
              const baseCruiseKmh = this.activeOrder?.crossesBridge ? 36 : 28;
              const targetSpeedMs =
                (baseCruiseKmh / 3.6) * turnFactor * obstacleSlow * (distGoal < 14 ? 0.62 : 1.0);
              if (this.speedMs < targetSpeedMs - 0.35) {
                forwardInput = 1;
              } else if (this.speedMs > targetSpeedMs + 0.8) {
                forwardInput = -0.6;
              }
            }
          }
        }
      }
    }

    // Engine & Fuel multipliers
    const engineMult = 1 + (vState.engineLevel - 1) * 0.12;
    const fuelMult = vState.fuel <= 0.5 ? 0.25 : 1.0;
    const maxSpeedMs = (spec.maxSpeedKmh / 3.6) * engineMult * fuelMult * (boost && spec.isMoto ? 1.08 : 1.0);
    const accel = spec.acceleration * engineMult * fuelMult;

    // Surface grip (rain & dirt road reduce traction)
    const isDirt = vState.x < -275;
    const grip = this.weather === 'chuva' ? 0.78 : isDirt ? 0.85 : 1.0;

    // Longitudinal speed update
    if (handbrake) {
      const decel = spec.braking * 1.45 * grip * dt;
      if (Math.abs(this.speedMs) <= decel) this.speedMs = 0;
      else this.speedMs -= Math.sign(this.speedMs) * decel;
    } else if (forwardInput > 0) {
      this.speedMs = Math.min(maxSpeedMs, this.speedMs + accel * dt);
    } else if (forwardInput < 0) {
      if (this.speedMs > 0.5) {
        this.speedMs = Math.max(0, this.speedMs - spec.braking * grip * dt);
      } else {
        this.speedMs = Math.max(-maxSpeedMs * 0.38, this.speedMs - accel * 0.65 * dt);
      }
    } else {
      // Natural rolling drag
      const drag = 4.2 * dt;
      if (Math.abs(this.speedMs) <= drag) this.speedMs = 0;
      else this.speedMs -= Math.sign(this.speedMs) * drag;
    }

    // Steering & Motorcycle lean
    const targetSteer = THREE.MathUtils.clamp(steerInput, -1, 1);
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 10, dt);

    const speedFactor = Math.min(1, Math.abs(this.speedMs) / 5.5);
    const reverseSign = this.speedMs < -0.2 ? -1 : 1;
    vState.yaw += this.steerAngle * spec.turnSpeed * speedFactor * reverseSign * grip * dt;

    // Move along forward vector (+Z in vehicle local space)
    const fx = Math.sin(vState.yaw);
    const fz = Math.cos(vState.yaw);
    const vx = fx * this.speedMs;
    const vz = fz * this.speedMs;
    const nextX = vState.x + vx * dt;
    const nextZ = vState.z + vz * dt;

    const curSpeedKmh = Math.abs(this.speedMs) * 3.6;
    if (curSpeedKmh > this.topSpeedReachedKmh) {
      this.topSpeedReachedKmh = curSpeedKmh;
      if (this.topSpeedReachedKmh >= 80) {
        this.checkAchievements('speed');
      }
    }

    if (this.activeOrder && this.deliveryPhase === 'TO_CUSTOMER') {
      this.activeOrderDistanceTraveled += Math.hypot(vx * dt, vz * dt);
    }

    // Continuous substepped collision detection (Jolt Physics equiv.) prevents tunneling at high speed
    const halfHullLen = spec.isMoto ? 0.55 : spec.length * 0.34;
    const hullRadius = spec.isMoto ? 0.44 : spec.width * 0.48;
    const prevX = vState.x;
    const prevZ = vState.z;
    const stepDist = Math.hypot(vx * dt, vz * dt);
    const substeps = Math.max(1, Math.min(12, Math.ceil(stepDist / 0.28)));
    let curX = vState.x;
    let curZ = vState.z;
    let resolved = {
      x: nextX,
      z: nextZ,
      hit: false,
      nx: 0,
      nz: 0,
      hitX: nextX,
      hitZ: nextZ,
    };

    for (let sub = 0; sub < substeps; sub++) {
      const subX = curX + (vx * dt) / substeps;
      const subZ = curZ + (vz * dt) / substeps;
      const res = this.resolveWorldCollisions(
        subX,
        subZ,
        vState.yaw,
        halfHullLen,
        hullRadius,
        spec.isMoto,
      );
      curX = res.x;
      curZ = res.z;
      if (res.hit) {
        resolved = res;
        break;
      }
      resolved = res;
    }

    // Hard post-step invariant: never allow the vehicle to end a frame inside a real building polygon
    if (
      this.realCityActive &&
      this.realCityManager?.getCollisionSystem?.()?.checkCircle?.(resolved.x, resolved.z, hullRadius * 0.72)
    ) {
      resolved.x = prevX;
      resolved.z = prevZ;
      resolved.hit = true;
      this.speedMs = 0;
    }

    // Dynamic pushable street props (cones, wooden crates, spare P13 LPG cylinders)
    this.world.dynamicProps.applyBodyImpulse(
      curX,
      curZ,
      vx,
      vz,
      hullRadius + 0.14,
      (kind, px, py, pz, spd) => {
        if (spd > 1.8) {
          this.world.particles.spawnBurst(
            px,
            py,
            pz,
            kind === 'cone' ? 0xf97316 : kind === 'cylinder' ? 0x38bdf8 : 0xb45309,
            5,
          );
          if (spd > 4.0) this.audio.playCylinderClank();
        }
      },
    );

    if (resolved.hit) {
      const vn = vx * resolved.nx + vz * resolved.nz;
      const impactKmh = Math.abs(vn) * 3.6;

      // Only damp/project when actually pushing INTO the wall (vn < 0).
      // Head-on impact stops immediately so vehicles never grind or tunnel into facades.
      if (vn < 0) {
        const localForward = -(resolved.nx * fx + resolved.nz * fz);
        if (localForward > 0.45 && this.speedMs > 0) {
          this.speedMs = 0;
        } else {
          const restitution = impactKmh > 32 ? 0.18 : 0.06;
          const newVx = vx - (1 + restitution) * vn * resolved.nx;
          const newVz = vz - (1 + restitution) * vn * resolved.nz;

          const projectedForward = (newVx * fx + newVz * fz) * 0.85;
          this.speedMs = projectedForward;
        }

        const cross = fx * resolved.nz - fz * resolved.nx;
        vState.yaw += cross * Math.min(0.06, Math.abs(vn) * 0.008);
      }

      if (this.autopilotActive && impactKmh > 6) {
        this.autopilotStats.collisions++;
      }

      if (impactKmh > 18) {
        const dmg = Math.min(18, Math.round((impactKmh - 15) * 0.24));
        vState.health = Math.max(10, vState.health - dmg);
        this.hitstopTimer = 0.035;
        this.cameraShake = Math.min(0.42, impactKmh * 0.0075);
        this.audio.playCollision(impactKmh / 75);

        // Ensure damage state exists
        if (!vState.damage) {
          vState.damage = {
            frontDentZ: 0,
            frontDentY: 0,
            twistAngleY: 0,
            forkBendAngle: 0,
            mirrorDroopLeft: 0,
            mirrorDroopRight: 0,
            headlightBroken: false,
          };
        }

        // Relative local impact direction
        const localForward = -(resolved.nx * fx + resolved.nz * fz);
        const rx = Math.cos(vState.yaw);
        const rz = -Math.sin(vState.yaw);
        const localLateral = -(resolved.nx * rx + resolved.nz * rz);
        const impactScale = Math.min(1.0, impactKmh / 65);

        // Head-on component push & crumple - only apply front dent when moving forward or head-on impact
        if (localForward > 0.15 && this.speedMs > 0.4) {
          vState.damage.frontDentZ = Math.min(0.22, vState.damage.frontDentZ + 0.045 * impactScale);
          vState.damage.frontDentY = Math.min(0.09, vState.damage.frontDentY + 0.02 * impactScale);
          vState.damage.forkBendAngle = Math.min(0.26, vState.damage.forkBendAngle + 0.065 * impactScale);
        }

        // Lateral twist & mirror drooping
        vState.damage.twistAngleY = THREE.MathUtils.clamp(
          vState.damage.twistAngleY + localLateral * 0.09 * impactScale,
          -0.22,
          0.22,
        );
        if (localLateral > 0.1 || impactKmh > 32) {
          vState.damage.mirrorDroopRight = Math.min(0.65, vState.damage.mirrorDroopRight + 0.25 * impactScale);
        }
        if (localLateral < -0.1 || impactKmh > 32) {
          vState.damage.mirrorDroopLeft = Math.min(0.65, vState.damage.mirrorDroopLeft + 0.25 * impactScale);
        }
        if (impactKmh > 36 || vState.health < 40) {
          vState.damage.headlightBroken = true;
        }

        // Heavy impact motorcycle tip/wobble & spring upright recovery (Jolt equiv.)
        if (spec.isMoto && impactKmh > 26) {
          const hitSide = resolved.nx * fz - resolved.nz * fx >= 0 ? 1 : -1;
          this.impactTiltVel += hitSide * Math.min(4.6, (impactKmh - 20) * 0.11);
        }

        // Directional Effekseer-equiv. sparks along impact normal + paint flecks
        this.world.particles.spawnCollisionSparks(
          resolved.hitX,
          this.surfaceY(resolved.hitX, resolved.hitZ) + 0.78,
          resolved.hitZ,
          resolved.nx,
          resolved.nz,
          Math.min(1, impactKmh / 65),
        );
        this.world.spawnBurstParticles(
          resolved.hitX,
          this.surfaceY(resolved.hitX, resolved.hitZ) + 0.85,
          resolved.hitZ,
          vState.colorHex,
          6,
        );

        this.syncVehicleVisuals();
      }
    }

    const bounds = this.getActiveWorldBounds();
    vState.x = THREE.MathUtils.clamp(resolved.x, bounds.minX, bounds.maxX);
    vState.z = THREE.MathUtils.clamp(resolved.z, bounds.minZ, bounds.maxZ);
    if (this.isMultiplayerSession && this.remotePlayersRenderer) {
      const mpCol = this.remotePlayersRenderer.resolveCollisionWithLocalPlayer(
        vState.x,
        vState.z,
        Math.max(0.75, spec.width * 0.56),
      );
      if (mpCol.bumped) {
        vState.x = THREE.MathUtils.clamp(mpCol.x, bounds.minX, bounds.maxX);
        vState.z = THREE.MathUtils.clamp(mpCol.z, bounds.minZ, bounds.maxZ);
        this.speedMs *= 0.88;
      }
    }
    if (this.realCityActive && this.realCityManager?.isInsideRiverWater?.(vState.x, vState.z)) {
      const rescued = this.realCityManager.snapToNearestRoad?.(vState.x, vState.z);
      if (rescued) {
        vState.x = rescued.x;
        vState.z = rescued.z;
        vState.yaw = rescued.yaw;
      }
      this.speedMs = 0;
      this.callbacks.onToast({
        title: 'Margem do Rio Paraíba',
        detail: 'Veículo recolocado na via mais próxima com segurança.',
        tone: 'warning',
      });
    }
    vState.y = this.surfaceY(vState.x, vState.z);

    // Fuel consumption
    const distMoved = Math.hypot(vx * dt, vz * dt);
    if (distMoved > 0.01) {
      const fuelBurn = (distMoved / 1000) * spec.fuelConsumption;
      vState.fuel = Math.max(0, vState.fuel - fuelBurn);
    }

    // Speed camera check
    if (this.fineCooldown > 0) this.fineCooldown -= dt;
    const speedKmh = Math.abs(this.speedMs) * 3.6;
    if (speedKmh > 60 && this.fineCooldown <= 0) {
      const nearRadar = this.getActivePois().find(
        (p) =>
          p.type === 'speed_camera' &&
          Math.hypot(vState.x - p.x, vState.z - p.z) < p.radius,
      );
      if (nearRadar) {
        this.fineCooldown = 12;
        const fine = 95;
        this.money = Math.max(0, this.money - fine);
        this.audio.playFineAlert();
        this.world.spawnBurstParticles(nearRadar.x, this.surfaceY(nearRadar.x, nearRadar.z) + 4.8, nearRadar.z, 0xffffff, 14);
        this.callbacks.onToast({
          title: `Multa de Radar (-R$ ${fine})`,
          detail: `Velocidade de ${Math.round(speedKmh)} km/h acima do limite de 50 km/h!`,
          tone: 'danger',
        });
      }
    }

    // Sync player coordinates to vehicle
    this.playerX = vState.x;
    this.playerZ = vState.z;
    this.playerYaw = vState.yaw;

    // Align vehicle mesh with terrain/bridge normal + yaw + motorcycle lean
    if (this.realCityActive && this.realCityManager?.getSurfaceNormal) {
      const [nx, ny, nz] = this.realCityManager.getSurfaceNormal(vState.x, vState.z);
      _tmpVec.set(nx, ny, nz);
    } else {
      groundNormalAt(vState.x, vState.z, _normalOut);
      _tmpVec.set(_normalOut.x, _normalOut.y, _normalOut.z);
    }
    _slopeQuat.setFromUnitVectors(_upVec, _tmpVec);
    _yawQuat.setFromAxisAngle(_upVec, vState.yaw);
    _finalQuat.multiplyQuaternions(_slopeQuat, _yawQuat);

    vInst.root.position.set(vState.x, vState.y, vState.z);
    vInst.root.quaternion.copy(_finalQuat);

    // Motorcycle bank lean on turns + damped crash tip/wobble recovery spring
    const targetLean = spec.isMoto
      ? -this.steerAngle * speedFactor * 0.34
      : -this.steerAngle * speedFactor * 0.04;
    this.leanAngle = THREE.MathUtils.damp(this.leanAngle, targetLean, 9, dt);
    const tiltSpring = -42 * this.impactTiltAngle - 7.5 * this.impactTiltVel;
    this.impactTiltVel += tiltSpring * dt;
    this.impactTiltAngle = THREE.MathUtils.clamp(
      this.impactTiltAngle + this.impactTiltVel * dt,
      -0.68,
      0.68,
    );
    vInst.root.rotateZ(this.leanAngle + this.impactTiltAngle);

    const longAccel = (this.speedMs - this.prevSpeedMs) / Math.max(0.004, dt);
    this.prevSpeedMs = this.speedMs;

    const targetPitch = THREE.MathUtils.clamp(
      -longAccel * (spec.isMoto ? 0.0062 : 0.0045),
      -0.11,
      0.12,
    );
    this.suspensionPitch = THREE.MathUtils.damp(this.suspensionPitch, targetPitch, 10, dt);

    const targetRoll = spec.isMoto
      ? 0
      : THREE.MathUtils.clamp(-this.steerAngle * speedFactor * 0.065, -0.09, 0.09);
    this.suspensionRoll = THREE.MathUtils.damp(this.suspensionRoll, targetRoll, 9, dt);

    // Speed-bump (Lombada) suspension impulse
    if (Math.abs(this.speedMs) > 2.2) {
      for (let i = 0; i < SPEED_BUMPS.length; i++) {
        const sb = SPEED_BUMPS[i];
        const distSb = Math.hypot(vState.x - sb.x, vState.z - sb.z);
        if (
          distSb < 1.25 &&
          Math.abs(this.suspensionBounceY) < 0.025 &&
          Math.abs(this.suspensionVelY) < 0.35
        ) {
          this.suspensionVelY = Math.min(2.1, Math.abs(this.speedMs) * 0.11);
          this.suspensionPitch -= 0.055;
          break;
        }
      }
    }

    const springForce = -115 * this.suspensionBounceY - 14 * this.suspensionVelY;
    this.suspensionVelY += springForce * dt;
    this.suspensionBounceY = THREE.MathUtils.clamp(
      this.suspensionBounceY + this.suspensionVelY * dt,
      -0.14,
      0.16,
    );

    vInst.chassisGroup.position.set(0, this.suspensionBounceY, 0);
    vInst.chassisGroup.rotation.set(this.suspensionPitch, 0, this.suspensionRoll);

    // Spin wheels & steer motorcycle front fork or car front wheels (procedural + rigged GLB)
    this.wheelSpin += (this.speedMs * dt) / spec.wheelRadius;
    vInst.wheels.forEach((w) => {
      w.rotation.x = this.wheelSpin;
    });
    if (vInst.frontForkGroup) {
      vInst.frontForkGroup.rotation.y = this.steerAngle * 0.44;
    }
    vInst.frontSteerWheels.forEach((fw) => {
      fw.rotation.y = this.steerAngle * 0.42;
    });

    if (vInst.glbWheels && vInst.glbWheels.length > 0) {
      vInst.glbWheels.forEach((gw) => {
        gw.rotation.x = this.wheelSpin;
      });
    }
    if (vInst.glbFrontWheels && vInst.glbFrontWheels.length > 0) {
      vInst.glbFrontWheels.forEach((gfw) => {
        gfw.rotation.y = this.steerAngle * 0.42;
      });
    }

    // Smooth entry/exit door animation on 4-wheeled GLB vehicles
    if (this.vehicleDoorOpenTimer > 0) {
      const rate = Math.abs(this.speedMs) > 2.2 ? 3.0 : 1.0;
      this.vehicleDoorOpenTimer = Math.max(0, this.vehicleDoorOpenTimer - dt * rate);
      const openAmt =
        this.vehicleDoorOpenTimer > 0
          ? Math.sin(Math.min(1, this.vehicleDoorOpenTimer / 1.15) * Math.PI) * 0.85
          : 0;
      vInst.glbDoorsL?.forEach((dl) => {
        dl.rotation.y = -openAmt;
      });
    } else if (vInst.glbDoorsL && vInst.glbDoorsL.length > 0 && vInst.glbDoorsL[0].rotation.y !== 0) {
      vInst.glbDoorsL.forEach((dl) => {
        dl.rotation.y = 0;
      });
    }

    // Sync rigged GLB headlight/taillight emissives with braking & night factor
    if (vInst.glbTaillightMat) {
      const braking = (forwardInput < 0 && this.speedMs > 0.5) || handbrake;
      vInst.glbTaillightMat.emissiveIntensity = braking
        ? 2.6
        : this.currentNightFactor > 0.28 || this.weather === 'chuva'
          ? 1.45
          : 0.45;
    }
    if (vInst.glbHeadlightMat) {
      const lightsOn = this.currentNightFactor > 0.28 || this.weather === 'chuva';
      vInst.glbHeadlightMat.emissiveIntensity = lightsOn
        ? THREE.MathUtils.lerp(1.5, 3.0, this.currentNightFactor)
        : 0.5;
    }

    if (vInst.steeringWheelMesh) {
      vInst.steeringWheelMesh.rotation.z = -this.steerAngle * 2.2;
    }
    const blinkOn = Math.floor(performance.now() / 360) % 2 === 0;
    if (vInst.turnSignalLeftMat) {
      vInst.turnSignalLeftMat.emissiveIntensity = this.steerAngle > 0.22 && blinkOn ? 2.6 : 0.05;
    }
    if (vInst.turnSignalRightMat) {
      vInst.turnSignalRightMat.emissiveIntensity = this.steerAngle < -0.22 && blinkOn ? 2.6 : 0.05;
    }

    // Pose rider seated in/on vehicle
    this.poseCharacterInVehicle(vInst, this.steerAngle, dt);

    // Update engine audio
    this.audio.updateEngine(
      true,
      this.activeVehicleId,
      Math.abs(this.speedMs) / maxSpeedMs,
      this.weather === 'chuva',
    );
  }

  private poseCharacterInVehicle(vInst: VehicleInstance, steer: number, dt = 0.016): void {
    const spec = VEHICLE_SPECS[this.activeVehicleId];
    this.playerChar.root.visible = spec.isMoto || this.cameraMode !== 'hood';
    this.playerChar.carriedCylinder.visible = false;

    // Transform seat anchor from vehicle chassis local space into world space
    _tmpVec.copy(vInst.riderSeatAnchor);
    if (spec.isMoto) {
      _tmpVec.y -= 0.72;
    } else {
      _tmpVec.y -= 0.78;
    }
    vInst.chassisGroup.localToWorld(_tmpVec);

    this.playerChar.root.position.copy(_tmpVec);
    this.playerChar.root.quaternion.copy(vInst.root.quaternion);

    const speedRatio = Math.min(1, Math.abs(this.speedMs) / 22);
    const longAccel = (this.speedMs - this.prevSpeedMs) / Math.max(0.008, dt);
    const brakePitch = THREE.MathUtils.clamp(-longAccel * 0.014, -0.14, 0.22);
    const idleVib = Math.abs(this.speedMs) < 0.4 ? Math.sin(performance.now() * 0.045) * 0.012 : 0;

    if (spec.isMoto) {
      // Smooth blended mount/settle bounce (ozz-animation equiv.)
      this.mountBlend = THREE.MathUtils.damp(this.mountBlend, 1.0, 9, dt);
      const settleOffset = (1 - this.mountBlend) * 0.14;

      // Aerodynamic forward tuck on accel, lean-forward brace on braking & corner head-look
      this.playerChar.torsoGroup.position.set(0, 0.86 + settleOffset, 0);
      this.playerChar.torsoGroup.rotation.x = THREE.MathUtils.damp(
        this.playerChar.torsoGroup.rotation.x,
        -0.18 - speedRatio * 0.16 + brakePitch,
        12,
        dt,
      );
      this.playerChar.torsoGroup.rotation.y = THREE.MathUtils.damp(
        this.playerChar.torsoGroup.rotation.y,
        steer * 0.14,
        12,
        dt,
      );
      this.playerChar.torsoGroup.rotation.z = THREE.MathUtils.damp(
        this.playerChar.torsoGroup.rotation.z,
        -steer * speedRatio * 0.18,
        12,
        dt,
      );
      this.playerChar.head.rotation.set(
        THREE.MathUtils.damp(this.playerChar.head.rotation.x, 0.12 + speedRatio * 0.08 - brakePitch * 0.35, 12, dt),
        THREE.MathUtils.damp(this.playerChar.head.rotation.y, steer * 0.38, 12, dt),
        0,
      );

      // Analytic 2-bone steering handlebar IK blend so rider hands track turning grips smoothly
      const barSwing = steer * 0.44;
      const leftReachBoost = Math.max(0, -barSwing) * 0.24 - Math.max(0, barSwing) * 0.18;
      const rightReachBoost = Math.max(0, barSwing) * 0.24 - Math.max(0, -barSwing) * 0.18;
      this.playerChar.leftArm.rotation.set(
        -0.92 - leftReachBoost + idleVib,
        -barSwing * 0.58,
        0.18 + steer * 0.08,
      );
      this.playerChar.leftForearm.rotation.set(
        -0.46 + leftReachBoost * 0.65,
        barSwing * 0.26,
        0,
      );
      this.playerChar.rightArm.rotation.set(
        -0.92 - rightReachBoost - idleVib,
        -barSwing * 0.58,
        -0.18 + steer * 0.08,
      );
      this.playerChar.rightForearm.rotation.set(
        -0.46 + rightReachBoost * 0.65,
        barSwing * 0.26,
        0,
      );

      // Thighs + bent knees resting boots on motorcycle footpegs
      this.playerChar.leftLeg.rotation.set(-0.88, 0.1, 0.22);
      this.playerChar.leftShin.rotation.set(1.02, 0, 0);
      this.playerChar.rightLeg.rotation.set(-0.88, -0.1, -0.22);
      this.playerChar.rightShin.rotation.set(1.02, 0, 0);
    } else {
      // Upright seated posture inside car/van/truck cab
      this.playerChar.torsoGroup.position.set(0, 0.86, 0);
      this.playerChar.torsoGroup.rotation.set(-0.04 + brakePitch * 0.4, 0, 0);
      this.playerChar.head.rotation.set(
        0.02,
        THREE.MathUtils.damp(this.playerChar.head.rotation.y, steer * 0.28, 12, dt),
        0,
      );

      this.playerChar.leftArm.rotation.set(-0.82 - steer * 0.14, -steer * 0.26, 0.16);
      this.playerChar.leftForearm.rotation.set(-0.62 + steer * 0.1, steer * 0.18, 0);
      this.playerChar.rightArm.rotation.set(-0.82 + steer * 0.14, -steer * 0.26, -0.16);
      this.playerChar.rightForearm.rotation.set(-0.62 - steer * 0.1, steer * 0.18, 0);

      this.playerChar.leftLeg.rotation.set(-1.35, 0, 0.08);
      this.playerChar.leftShin.rotation.set(1.32, 0, 0);
      this.playerChar.rightLeg.rotation.set(-1.35, 0, -0.08);
      this.playerChar.rightShin.rotation.set(1.32, 0, 0);
    }
  }

  private updateOnFootPhysics(dt: number): void {
    const forward =
      (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') ? 1 : 0) -
      (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown') ? 1 : 0) -
      this.touchJoyY;

    const strafe =
      (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight') ? 1 : 0) -
      (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft') ? 1 : 0) +
      this.touchJoyX;

    const sprinting =
      (this.heldKeys.has('ShiftLeft') ||
        this.heldKeys.has('ShiftRight') ||
        this.touchSprinting) &&
      !this.carryingOnFoot;

    const moveSpeed = this.carryingOnFoot ? 4.2 : sprinting ? 8.4 : 5.2;

    // True GTA camera-relative horizontal movement basis
    const camAngle =
      this.cameraMode === 'first_person'
        ? this.cameraOrbitYaw
        : this.cameraOrbitYaw + Math.PI;
    const camForwardX = Math.sin(camAngle);
    const camForwardZ = Math.cos(camAngle);
    const camRightX = -Math.cos(camAngle);
    const camRightZ = Math.sin(camAngle);

    let mx = camForwardX * forward + camRightX * strafe;
    let mz = camForwardZ * forward + camRightZ * strafe;
    const mag = Math.hypot(mx, mz);

    let turnDelta = 0;
    if (mag > 0.08) {
      mx /= mag;
      mz /= mag;
      const targetYaw = Math.atan2(mx, mz);
      // Shortest angle interpolation
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      turnDelta = THREE.MathUtils.clamp(diff, -1, 1);
      this.playerYaw += diff * Math.min(1, dt * 13);

      const nextX = this.playerX + mx * moveSpeed * dt;
      const nextZ = this.playerZ + mz * moveSpeed * dt;
      const resolved = this.resolveWorldCollisions(nextX, nextZ, this.playerYaw, 0, 0.44, true);
      const bounds = this.getActiveWorldBounds();
      this.playerX = THREE.MathUtils.clamp(resolved.x, bounds.minX, bounds.maxX);
      this.playerZ = THREE.MathUtils.clamp(resolved.z, bounds.minZ, bounds.maxZ);
      if (this.isMultiplayerSession && this.remotePlayersRenderer) {
        const mpCol = this.remotePlayersRenderer.resolveCollisionWithLocalPlayer(
          this.playerX,
          this.playerZ,
          0.46,
        );
        if (mpCol.bumped) {
          this.playerX = THREE.MathUtils.clamp(mpCol.x, bounds.minX, bounds.maxX);
          this.playerZ = THREE.MathUtils.clamp(mpCol.z, bounds.minZ, bounds.maxZ);
        }
      }
      if (this.realCityActive && this.realCityManager?.isInsideRiverWater?.(this.playerX, this.playerZ)) {
        const rescued = this.realCityManager.snapToNearestRoad?.(this.playerX, this.playerZ);
        if (rescued) {
          this.playerX = rescued.x;
          this.playerZ = rescued.z;
        }
      }
    }

    // Jump & gravity
    const gy = this.surfaceY(this.playerX, this.playerZ);
    if (this.heldKeys.has('Space') && this.playerOnGround) {
      this.playerVy = 6.2;
      this.playerOnGround = false;
    }
    this.playerVy -= 18 * dt;
    let py = this.playerChar.root.position.y + this.playerVy * dt;
    if (py <= gy) {
      py = gy;
      this.playerVy = 0;
      this.playerOnGround = true;
    }

    this.playerChar.root.visible = true;
    this.playerChar.root.position.set(this.playerX, py, this.playerZ);
    this.playerChar.root.rotation.set(0, this.playerYaw, 0);
    this.playerChar.carriedCylinder.visible = this.carryingOnFoot;

    const moving = mag > 0.08;
    const dampRate = 14;

    if (!this.playerOnGround) {
      // Airborne jump tuck pose
      this.playerChar.torsoGroup.rotation.x = THREE.MathUtils.damp(
        this.playerChar.torsoGroup.rotation.x,
        0.14,
        dampRate,
        dt,
      );
      this.playerChar.leftLeg.rotation.x = THREE.MathUtils.damp(
        this.playerChar.leftLeg.rotation.x,
        -0.48,
        dampRate,
        dt,
      );
      this.playerChar.leftShin.rotation.x = THREE.MathUtils.damp(
        this.playerChar.leftShin.rotation.x,
        0.88,
        dampRate,
        dt,
      );
      this.playerChar.rightLeg.rotation.x = THREE.MathUtils.damp(
        this.playerChar.rightLeg.rotation.x,
        -0.24,
        dampRate,
        dt,
      );
      this.playerChar.rightShin.rotation.x = THREE.MathUtils.damp(
        this.playerChar.rightShin.rotation.x,
        0.62,
        dampRate,
        dt,
      );
      if (!this.carryingOnFoot) {
        this.playerChar.leftArm.rotation.x = THREE.MathUtils.damp(
          this.playerChar.leftArm.rotation.x,
          -0.68,
          dampRate,
          dt,
        );
        this.playerChar.rightArm.rotation.x = THREE.MathUtils.damp(
          this.playerChar.rightArm.rotation.x,
          -0.68,
          dampRate,
          dt,
        );
      }
    } else if (moving) {
      // Smooth multi-joint walking / sprinting stride with knee flexion & elbow swing
      this.charRunCycle += dt * (sprinting ? 13.5 : 8.5);
      const p = this.charRunCycle;
      const amp = sprinting ? 0.82 : 0.52;
      const bob = Math.abs(Math.sin(p)) * (sprinting ? 0.055 : 0.028);

      this.playerChar.torsoGroup.position.y = 0.86 + bob;
      this.playerChar.torsoGroup.rotation.x = THREE.MathUtils.damp(
        this.playerChar.torsoGroup.rotation.x,
        this.carryingOnFoot ? 0.08 : sprinting ? 0.22 : 0.08,
        dampRate,
        dt,
      );
      this.playerChar.torsoGroup.rotation.z = THREE.MathUtils.damp(
        this.playerChar.torsoGroup.rotation.z,
        -turnDelta * 0.14,
        dampRate,
        dt,
      );
      this.playerChar.head.rotation.y = THREE.MathUtils.damp(
        this.playerChar.head.rotation.y,
        turnDelta * 0.35,
        dampRate,
        dt,
      );

      const lHip = Math.sin(p) * amp;
      const rHip = Math.sin(p + Math.PI) * amp;
      const lKnee = Math.max(0.06, -Math.cos(p) * (sprinting ? 1.15 : 0.72));
      const rKnee = Math.max(0.06, -Math.cos(p + Math.PI) * (sprinting ? 1.15 : 0.72));

      this.playerChar.leftLeg.rotation.set(lHip, 0, 0);
      this.playerChar.leftShin.rotation.set(lKnee, 0, 0);
      this.playerChar.rightLeg.rotation.set(rHip, 0, 0);
      this.playerChar.rightShin.rotation.set(rKnee, 0, 0);

      if (!this.carryingOnFoot) {
        const lSh = -Math.sin(p) * amp * 0.92;
        const rSh = -Math.sin(p + Math.PI) * amp * 0.92;
        this.playerChar.leftArm.rotation.set(lSh, 0, 0.08);
        this.playerChar.leftForearm.rotation.set(-0.22 - Math.max(0, -lSh) * 0.65, 0, 0);
        this.playerChar.rightArm.rotation.set(rSh, 0, -0.08);
        this.playerChar.rightForearm.rotation.set(-0.22 - Math.max(0, -rSh) * 0.65, 0, 0);
      }
    } else {
      // Relaxed standing idle with subtle breathing
      const breath = Math.sin(performance.now() * 0.0028) * 0.025;
      this.playerChar.torsoGroup.position.y = 0.86;
      this.playerChar.torsoGroup.rotation.x = THREE.MathUtils.damp(
        this.playerChar.torsoGroup.rotation.x,
        this.carryingOnFoot ? 0.06 : breath,
        dampRate,
        dt,
      );
      this.playerChar.torsoGroup.rotation.z = THREE.MathUtils.damp(
        this.playerChar.torsoGroup.rotation.z,
        0,
        dampRate,
        dt,
      );
      this.playerChar.head.rotation.y = THREE.MathUtils.damp(
        this.playerChar.head.rotation.y,
        0,
        dampRate,
        dt,
      );

      this.playerChar.leftLeg.rotation.x = THREE.MathUtils.damp(this.playerChar.leftLeg.rotation.x, 0, dampRate, dt);
      this.playerChar.leftShin.rotation.x = THREE.MathUtils.damp(this.playerChar.leftShin.rotation.x, 0.04, dampRate, dt);
      this.playerChar.rightLeg.rotation.x = THREE.MathUtils.damp(this.playerChar.rightLeg.rotation.x, 0, dampRate, dt);
      this.playerChar.rightShin.rotation.x = THREE.MathUtils.damp(this.playerChar.rightShin.rotation.x, 0.04, dampRate, dt);

      if (!this.carryingOnFoot) {
        this.playerChar.leftArm.rotation.x = THREE.MathUtils.damp(this.playerChar.leftArm.rotation.x, 0, dampRate, dt);
        this.playerChar.leftArm.rotation.z = 0.08;
        this.playerChar.leftForearm.rotation.x = THREE.MathUtils.damp(this.playerChar.leftForearm.rotation.x, -0.16, dampRate, dt);
        this.playerChar.rightArm.rotation.x = THREE.MathUtils.damp(this.playerChar.rightArm.rotation.x, 0, dampRate, dt);
        this.playerChar.rightArm.rotation.z = -0.08;
        this.playerChar.rightForearm.rotation.x = THREE.MathUtils.damp(this.playerChar.rightForearm.rotation.x, -0.16, dampRate, dt);
      }
    }

    if (this.carryingOnFoot) {
      // Arms & elbows wrap securely around the P13 cylinder
      this.playerChar.leftArm.rotation.set(-0.88, 0.22, 0.14);
      this.playerChar.leftForearm.rotation.set(-0.82, -0.18, 0);
      this.playerChar.rightArm.rotation.set(-0.88, -0.22, -0.14);
      this.playerChar.rightForearm.rotation.set(-0.82, 0.18, 0);
    }

    this.audio.updateEngine(false, this.activeVehicleId, 0, this.weather === 'chuva');
  }

  private resolveWorldCollisions(
    x: number,
    z: number,
    yaw: number,
    halfLen: number,
    radius: number,
    canEnterAlley: boolean,
  ): { x: number; z: number; hit: boolean; nx: number; nz: number; hitX: number; hitZ: number } {
    let rx = x;
    let rz = z;
    let hit = false;
    let accumNx = 0;
    let accumNz = 0;
    let hitX = x;
    let hitZ = z;

    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const sampleOffsets = halfLen > 0.05 ? [-halfLen, 0, halfLen] : [0];

    for (let s = 0; s < sampleOffsets.length; s++) {
      const off = sampleOffsets[s];
      const sx = rx + fx * off;
      const sz = rz + fz * off;

      if (this.realCityActive && this.realCityManager) {
        // Exact polygon collision matching visible diagonal OSM building footprints (no invisible AABB corners!)
        const polyRes = this.realCityManager
          .getCollisionSystem()
          .resolvePolygonDisplacement(sx, sz, radius);
        if (polyRes.collided) {
          hit = true;
          rx += polyRes.x - sx;
          rz += polyRes.z - sz;
          accumNx += polyRes.nx;
          accumNz += polyRes.nz;
          hitX = polyRes.hitX;
          hitZ = polyRes.hitZ;
        }
        continue;
      }

      // O(1) Spatial Hash Grid broadphase query (Jolt Physics equiv.)
      this.world.spatialGrid.queryNear(sx, sz, radius + 1.5, this.nearAabbs, this.nearCircles);

      // 1. Building & Yard Wall AABBs (spatial bucket only)
      for (let i = 0; i < this.nearAabbs.length; i++) {
        const c = this.nearAabbs[i];
        if (
          sx + radius < c.minX ||
          sx - radius > c.maxX ||
          sz + radius < c.minZ ||
          sz - radius > c.maxZ
        ) {
          continue;
        }
        const closestX = Math.max(c.minX, Math.min(sx, c.maxX));
        const closestZ = Math.max(c.minZ, Math.min(sz, c.maxZ));
        let dx = sx - closestX;
        let dz = sz - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          hit = true;
          let dist = Math.sqrt(distSq);
          if (dist < 0.0001) {
            // Inside AABB fallback: push toward nearest face
            const dLeft = Math.abs(sx - c.minX);
            const dRight = Math.abs(c.maxX - sx);
            const dTop = Math.abs(sz - c.minZ);
            const dBot = Math.abs(c.maxZ - sz);
            const m = Math.min(dLeft, dRight, dTop, dBot);
            if (m === dLeft) { dx = -1; dz = 0; }
            else if (m === dRight) { dx = 1; dz = 0; }
            else if (m === dTop) { dx = 0; dz = -1; }
            else { dx = 0; dz = 1; }
            dist = 0;
          } else {
            dx /= dist;
            dz /= dist;
          }
          const overlap = radius - dist;
          rx += dx * overlap;
          rz += dz * overlap;
          accumNx += dx;
          accumNz += dz;
          hitX = closestX;
          hitZ = closestZ;
        }
      }

      // 2. Cylindrical World Props (Utility Poles, Tree Trunks, LPG Sphere, Canopy Pillars)
      for (let i = 0; i < this.nearCircles.length; i++) {
        const cc = this.nearCircles[i];
        const minDist = radius + cc.radius;
        const dx = sx - cc.x;
        const dz = sz - cc.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          hit = true;
          const dist = Math.sqrt(distSq) || 0.001;
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;
          rx += nx * overlap;
          rz += nz * overlap;
          accumNx += nx;
          accumNz += nz;
          hitX = cc.x + nx * cc.radius;
          hitZ = cc.z + nz * cc.radius;
        }
      }

      // 3. Narrow Alley restriction for wide 4-wheeled vehicles
      if (!canEnterAlley) {
        if (sx + radius > -204 && sx - radius < -196 && sz > -256 && sz < -64) {
          hit = true;
          const pushLeft = sx < -200;
          const nx = pushLeft ? -1 : 1;
          rx += pushLeft ? -204 - (sx + radius) : -196 - (sx - radius);
          accumNx += nx;
          hitX = pushLeft ? -204 : -196;
          hitZ = sz;
        }
        if (sz + radius > -114 && sz - radius < -106 && sx > -236 && sx < -154) {
          hit = true;
          const pushTop = sz < -110;
          const nz = pushTop ? -1 : 1;
          rz += pushTop ? -114 - (sz + radius) : -106 - (sz - radius);
          accumNz += nz;
          hitX = sx;
          hitZ = pushTop ? -114 : -106;
        }
      }

      // 4. Multi-circle AI Traffic Vehicle collisions with knockback impulse
      for (let i = 0; i < this.trafficAgents.length; i++) {
        const ag = this.trafficAgents[i];
        const agRadius = ag.width * 0.48;
        const minDist = radius + agRadius;
        if (
          Math.abs(sx - ag.x) > ag.length * 0.55 + minDist ||
          Math.abs(sz - ag.z) > ag.length * 0.55 + minDist
        ) {
          continue;
        }

        const agFx = Math.sin(ag.yaw);
        const agFz = Math.cos(ag.yaw);
        const agHalfLen = ag.length * 0.28;

        for (let k = -1; k <= 1; k += 2) {
          const ax = ag.x + agFx * agHalfLen * k;
          const az = ag.z + agFz * agHalfLen * k;
          const dx = sx - ax;
          const dz = sz - az;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            hit = true;
            const dist = Math.sqrt(distSq) || 0.001;
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = minDist - dist;
            rx += nx * overlap * 0.72;
            rz += nz * overlap * 0.72;
            ag.x -= nx * overlap * 0.28;
            ag.z -= nz * overlap * 0.28;
            ag.speed *= 0.25;
            ag.stunTimer = 1.8;
            accumNx += nx;
            accumNz += nz;
            hitX = ax + nx * agRadius;
            hitZ = az + nz * agRadius;
          }
        }
      }
    }

    const nLen = Math.hypot(accumNx, accumNz) || 1;
    return {
      x: rx,
      z: rz,
      hit,
      nx: accumNx / nLen,
      nz: accumNz / nLen,
      hitX,
      hitZ,
    };
  }

  private getCurrentInteractionPrompt(): InteractionPrompt | null {
    const vState = this.ownedVehicles[this.activeVehicleId];
    const maxCap = this.getMaxCargoCapacity(this.activeVehicleId);

    // 1. Check Active Delivery Dropoff
    if (
      this.activeOrder &&
      this.deliveryPhase === 'TO_CUSTOMER' &&
      Math.hypot(this.playerX - this.activeOrder.targetX, this.playerZ - this.activeOrder.targetZ) < 9.5
    ) {
      const totalCyl = vState.loadedCylinders + (this.carryingOnFoot ? 1 : 0);
      if (totalCyl >= this.activeOrder.cylindersRequired) {
        return {
          id: 'deliver',
          label: `Entregar ${this.activeOrder.cylindersRequired}x Botijão para ${this.activeOrder.clientName}`,
          sublabel: 'Descarregar, tocar campainha e receber pagamento',
          actionType: 'deliver_cylinder',
        };
      }
    }

    const activePois = this.getActivePois();

    // 2. Check Depot / Owned Branch Loading Bay
    const nearDepot = activePois.find(
      (p) => p.type === 'depot' && Math.hypot(this.playerX - p.x, this.playerZ - p.z) < p.radius + 4,
    );
    const nearOwnedBranch = this.company.branches.find(
      (b) => b.owned && !this.realCityActive && Math.hypot(this.playerX - b.x, this.playerZ - b.z) < 15,
    );

    if (nearDepot || nearOwnedBranch) {
      const totalCarried = vState.loadedCylinders + (this.carryingOnFoot ? 1 : 0);
      const needed = this.activeOrder
        ? Math.max(0, this.activeOrder.cylindersRequired - totalCarried)
        : Math.max(0, maxCap - vState.loadedCylinders);

      if (needed > 0 && this.company.stockFull > 0) {
        return {
          id: 'load_depot',
          label: `Carregar Botijão de Gás (${this.company.stockFull} em estoque)`,
          sublabel: this.inVehicle
            ? 'Prender botijão no suporte do veículo'
            : 'Pegar botijão para levar ao veículo',
          actionType: 'load_cylinder',
        };
      }
    }

    // 3. Check Gas Station Refuel
    const nearGas = activePois.find(
      (p) => p.type === 'gas_station' && Math.hypot(this.playerX - p.x, this.playerZ - p.z) < p.radius,
    );
    if (nearGas && vState.fuel < 98) {
      const cost = Math.max(15, Math.round((100 - vState.fuel) * 0.75));
      return {
        id: 'refuel',
        label: `Abastecer Veículo (R$ ${cost})`,
        sublabel: nearGas.name,
        actionType: 'refuel',
        cost,
      };
    }

    // 4. Check Mechanic Workshop Repair
    const nearWorkshop = activePois.find(
      (p) => p.type === 'workshop' && Math.hypot(this.playerX - p.x, this.playerZ - p.z) < p.radius + 2,
    );
    if (nearWorkshop && vState.health < 98) {
      const cost = Math.max(25, Math.round((100 - vState.health) * 1.3));
      return {
        id: 'repair',
        label: `Consertar Veículo (R$ ${cost})`,
        sublabel: nearWorkshop.name,
        actionType: 'repair',
        cost,
      };
    }

    // 5. Check Wholesale Plant (Atacadão do Gás)
    const nearWholesale = activePois.find(
      (p) => p.type === 'wholesale' && Math.hypot(this.playerX - p.x, this.playerZ - p.z) < p.radius + 3,
    );
    if (nearWholesale && this.company.stockFull < this.company.maxStock) {
      return {
        id: 'wholesale',
        label: 'Comprar Lote +5 Botijões (R$ 310)',
        sublabel: 'Atacadão do Gás — Preço de fábrica',
        actionType: 'wholesale_buy',
        cost: 310,
      };
    }

    // 6. On foot near ANY owned vehicle -> Enter that specific vehicle
    if (!this.inVehicle) {
      let closestId: VehicleTypeId | null = null;
      let closestDist = 4.6;
      for (const id of Object.keys(VEHICLE_SPECS) as VehicleTypeId[]) {
        if (!this.isVehicleOwned(id)) continue;
        const vs = this.ownedVehicles[id];
        const d = Math.hypot(this.playerX - vs.x, this.playerZ - vs.z);
        if (d < closestDist) {
          closestDist = d;
          closestId = id;
        }
      }
      if (closestId) {
        const vehSpec = VEHICLE_SPECS[closestId];
        const actionVerb = vehSpec.isMoto ? 'Subir na moto' : 'Entrar no carro';
        return {
          id: `enter_veh_${closestId}`,
          vehicleId: closestId,
          label: this.carryingOnFoot
            ? `Prender Botijão e ${actionVerb} (${vehSpec.name})`
            : `${actionVerb} (${vehSpec.name})`,
          actionType: 'enter_vehicle',
        };
      }
    }

    return null;
  }

  private checkInteractions(): void {
    if (!this.justPressedKeys.has('KeyE')) return;

    const prompt = this.getCurrentInteractionPrompt();
    if (!prompt) {
      // Default E behavior: dismount/mount vehicle
      this.toggleVehicleMount();
      return;
    }

    const vState = this.ownedVehicles[this.activeVehicleId];
    const maxCap = this.getMaxCargoCapacity(this.activeVehicleId);

    switch (prompt.actionType) {
      case 'deliver_cylinder': {
        this.wasInVehicleBeforeAnim = this.inVehicle;
        this.inVehicle = false;
        this.speedMs = 0;
        this.deliveryPhase = 'UNLOADING_ANIM';
        this.animTimer = 0;
        this.audio.playCylinderClank();
        break;
      }
      case 'load_cylinder': {
        if (this.inVehicle) {
          // Animated loading sequence onto vehicle rack!
          this.wasInVehicleBeforeAnim = true;
          this.inVehicle = false;
          this.speedMs = 0;
          this.deliveryPhase = 'LOADING_ANIM';
          this.animTimer = 0;
          this.audio.playCylinderClank();
        } else {
          // On foot: pick up 1 cylinder in hands (or if already carrying, load onto vehicle if nearby)
          if (!this.carryingOnFoot && this.company.stockFull > 0) {
            this.carryingOnFoot = true;
            this.company.stockFull--;
            this.audio.playCylinderClank();
            this.callbacks.onToast({
              title: 'Botijão P13 nos braços',
              detail: 'Leve até o seu veículo e pressione E para prender no suporte.',
              tone: 'info',
            });
          } else if (this.carryingOnFoot && vState.loadedCylinders < maxCap) {
            this.carryingOnFoot = false;
            vState.loadedCylinders++;
            this.audio.playCylinderClank();
            this.syncVehicleVisuals();
          }
        }
        break;
      }
      case 'refuel':
        this.refuelActiveVehicle(false);
        break;
      case 'repair':
        this.repairActiveVehicle(false);
        break;
      case 'wholesale_buy':
        this.buyWholesaleStock(5);
        break;
      case 'enter_vehicle':
        this.toggleVehicleMount(prompt.vehicleId);
        break;
    }
    this.pushHudSnapshot();
  }

  /**
   * 3D Choreography for Loading Cylinder onto Vehicle & Customer Doorbell Delivery
   */
  private updateDeliveryAnimation(dt: number): void {
    this.animTimer += dt;
    const vState = this.ownedVehicles[this.activeVehicleId];
    const vInst = this.ensureVehicleMesh(this.activeVehicleId);
    const maxCap = this.getMaxCargoCapacity(this.activeVehicleId);

    this.playerChar.root.visible = true;

    if (this.deliveryPhase === 'LOADING_ANIM') {
      // Two-stage squat-and-hoist loading choreography onto vehicle rack
      const sideX = vState.x + Math.sin(vState.yaw + Math.PI / 2) * 1.15;
      const sideZ = vState.z + Math.cos(vState.yaw + Math.PI / 2) * 1.15;
      const gy = this.surfaceY(sideX, sideZ);
      this.playerChar.root.position.set(sideX, gy, sideZ);
      this.playerChar.root.lookAt(vState.x, gy, vState.z);
      this.playerChar.carriedCylinder.visible = true;

      if (this.animTimer < 0.42) {
        const s = Math.sin((this.animTimer / 0.42) * Math.PI);
        this.playerChar.torsoGroup.position.y = 0.84 - s * 0.16;
        this.playerChar.torsoGroup.rotation.x = s * 0.42;
        this.playerChar.leftLeg.rotation.set(-s * 0.55, 0, 0.08);
        this.playerChar.leftShin.rotation.set(s * 0.95, 0, 0);
        this.playerChar.rightLeg.rotation.set(-s * 0.55, 0, -0.08);
        this.playerChar.rightShin.rotation.set(s * 0.95, 0, 0);
        this.playerChar.carriedCylinder.position.set(0, 0.02, 0.38);
        this.playerChar.leftArm.rotation.set(-0.75, 0.18, 0.1);
        this.playerChar.leftForearm.rotation.set(-0.55, 0, 0);
        this.playerChar.rightArm.rotation.set(-0.75, -0.18, -0.1);
        this.playerChar.rightForearm.rotation.set(-0.55, 0, 0);
      } else {
        const lift = Math.sin(Math.min(1, (this.animTimer - 0.42) / 0.78) * Math.PI * 0.65);
        this.playerChar.torsoGroup.position.y = 0.84;
        this.playerChar.torsoGroup.rotation.x = -lift * 0.12;
        this.playerChar.leftLeg.rotation.set(0, 0, 0.05);
        this.playerChar.leftShin.rotation.set(0.05, 0, 0);
        this.playerChar.rightLeg.rotation.set(0, 0, -0.05);
        this.playerChar.rightShin.rotation.set(0.05, 0, 0);
        this.playerChar.carriedCylinder.position.set(0, 0.12 + lift * 0.46, 0.36);
        this.playerChar.leftArm.rotation.set(-1.35 - lift * 0.65, 0.18, 0.1);
        this.playerChar.leftForearm.rotation.set(-0.45, 0, 0);
        this.playerChar.rightArm.rotation.set(-1.35 - lift * 0.65, -0.18, -0.1);
        this.playerChar.rightForearm.rotation.set(-0.45, 0, 0);
      }

      if (this.animTimer >= 1.2) {
        const needed = this.activeOrder
          ? Math.min(maxCap - vState.loadedCylinders, this.activeOrder.cylindersRequired - vState.loadedCylinders)
          : maxCap - vState.loadedCylinders;
        const loadCount = Math.max(1, Math.min(needed, this.company.stockFull));
        this.company.stockFull -= loadCount;
        vState.loadedCylinders += loadCount;
        this.syncVehicleVisuals();
        this.audio.playCylinderClank();
        this.suspensionVelY = -1.15; // Realistic suspension dip when cylinder sets onto rack
        this.world.particles.spawnCylinderGlow(vState.x, gy + 1.05, vState.z, 0x38bdf8);

        this.playerChar.torsoGroup.position.y = 0.84;
        this.playerChar.torsoGroup.rotation.set(0, 0, 0);
        this.playerChar.carriedCylinder.visible = false;
        this.playerChar.carriedCylinder.position.set(0, 0.12, 0.36);
        this.inVehicle = this.wasInVehicleBeforeAnim;
        this.deliveryPhase = this.activeOrder ? 'TO_CUSTOMER' : null;
        if (this.isMultiplayerSession && this.activeOrder && this.mpManager) {
          void this.mpManager.updateOrderPhase(this.activeOrder.id, 'collected');
        }
        this.saveToStorage();
        this.pushHudSnapshot();
      }
      return;
    }

    if (!this.activeOrder) {
      this.deliveryPhase = null;
      return;
    }

    const house = this.realCityActive
      ? undefined
      : CUSTOMER_HOUSES.find(
          (h) =>
            Math.abs(h.dropX - this.activeOrder!.targetX) < 2 &&
            Math.abs(h.dropZ - this.activeOrder!.targetZ) < 2,
        );
    const gateHandle = house ? this.world.customerGates.get(house.id) : undefined;
    const gateX = gateHandle
      ? gateHandle.approachX
      : house
        ? THREE.MathUtils.lerp(house.dropX, house.houseX, 0.45)
        : this.activeOrder.targetX;
    const gateZ = gateHandle
      ? gateHandle.approachZ
      : house
        ? THREE.MathUtils.lerp(house.dropZ, house.houseZ, 0.45)
        : this.activeOrder.targetZ;
    const gy = this.surfaceY(gateX, gateZ);

    if (this.deliveryPhase === 'UNLOADING_ANIM') {
      // Character carries P13 cylinder from vehicle to customer's front gate with full stride
      const t = Math.min(1, this.animTimer / 0.92);
      const px = THREE.MathUtils.lerp(vState.x, gateX, t);
      const pz = THREE.MathUtils.lerp(vState.z, gateZ, t);
      this.playerChar.root.position.set(px, this.surfaceY(px, pz), pz);
      this.playerChar.root.lookAt(gateX, gy, gateZ);
      this.playerChar.carriedCylinder.visible = true;
      this.playerChar.carriedCylinder.position.set(0, 0.12, 0.36);

      const stride = t * 14;
      this.playerChar.torsoGroup.position.y = 0.84 + Math.abs(Math.sin(stride)) * 0.03;
      this.playerChar.torsoGroup.rotation.x = 0.08;
      this.playerChar.leftArm.rotation.set(-0.88, 0.22, 0.14);
      this.playerChar.leftForearm.rotation.set(-0.82, -0.18, 0);
      this.playerChar.rightArm.rotation.set(-0.88, -0.22, -0.14);
      this.playerChar.rightForearm.rotation.set(-0.82, 0.18, 0);
      this.playerChar.leftLeg.rotation.set(Math.sin(stride) * 0.48, 0, 0);
      this.playerChar.leftShin.rotation.set(Math.max(0.06, -Math.cos(stride) * 0.68), 0, 0);
      this.playerChar.rightLeg.rotation.set(-Math.sin(stride) * 0.48, 0, 0);
      this.playerChar.rightShin.rotation.set(Math.max(0.06, Math.cos(stride) * 0.68), 0, 0);

      if (this.animTimer >= 0.92) {
        this.deliveryPhase = 'RINGING_ANIM';
        this.animTimer = 0;
        this.activeGateHouseId = house ? house.id : null;
        this.audio.playDoorbell();

        // Attach deterministic CC0 Quaternius rigged character to Customer NPC (fallback procedural always ready)
        this.ensureCustomerGlbForHouse(house ? house.id : 'default');

        // Spawn Customer NPC inside house yard walking toward opening gate!
        this.customerNpc.root.visible = true;
        this.customerNpc.propCash.visible = false;
        this.customerNpc.propCard.visible = false;
        const startX = house ? house.houseX : gateX;
        const startZ = house ? house.houseZ : gateZ;
        this.customerNpc.root.position.set(startX, this.surfaceY(startX, startZ), startZ);
        this.playCustomerClip('walk', 0.08, 1.05);
      }
    } else if (this.deliveryPhase === 'RINGING_ANIM') {
      // Player reaches out to ring doorbell while iron gate swings open & Customer NPC walks out waving
      const t = Math.min(1, this.animTimer / 1.0);
      const smooth = t * t * (3 - 2 * t);
      this.playerChar.carriedCylinder.visible = false;
      this.playerChar.torsoGroup.position.y = 0.84;
      this.playerChar.torsoGroup.rotation.x = 0.05;
      this.playerChar.rightArm.rotation.set(-1.32, 0, -0.08);
      this.playerChar.rightForearm.rotation.set(-0.22, 0, 0);
      this.playerChar.leftArm.rotation.set(0, 0, 0.1);
      this.playerChar.leftForearm.rotation.set(-0.2, 0, 0);
      this.playerChar.leftLeg.rotation.set(0, 0, 0);
      this.playerChar.leftShin.rotation.set(0.04, 0, 0);
      this.playerChar.rightLeg.rotation.set(0, 0, 0);
      this.playerChar.rightShin.rotation.set(0.04, 0, 0);

      if (house) {
        this.playerChar.root.lookAt(house.houseX, gy, house.houseZ);
      }

      if (gateHandle) {
        gateHandle.pivot.rotation.y = -1.42 * smooth;
        const ringPulse = 1 + Math.sin(t * Math.PI * 3) * 0.7;
        gateHandle.bellRing.scale.setScalar(ringPulse);
      }

      const startX = house ? house.houseX : gateX;
      const startZ = house ? house.houseZ : gateZ;
      const npcX = THREE.MathUtils.lerp(startX, gateX, smooth * 0.78);
      const npcZ = THREE.MathUtils.lerp(startZ, gateZ, smooth * 0.78);
      this.customerNpc.root.position.set(npcX, this.surfaceY(npcX, npcZ), npcZ);
      this.customerNpc.root.lookAt(this.playerChar.root.position.x, gy, this.playerChar.root.position.z);

      if (this.customerMixer) {
        if (t > 0.72) {
          this.playCustomerClip('victory', 0.15, 1.0);
        }
        this.customerMixer.update(dt);
      } else {
        const npcStride = t * 13;
        this.customerNpc.leftLeg.rotation.set(Math.sin(npcStride) * 0.45, 0, 0);
        this.customerNpc.leftShin.rotation.set(Math.max(0.06, -Math.cos(npcStride) * 0.65), 0, 0);
        this.customerNpc.rightLeg.rotation.set(-Math.sin(npcStride) * 0.45, 0, 0);
        this.customerNpc.rightShin.rotation.set(Math.max(0.06, Math.cos(npcStride) * 0.65), 0, 0);
        // Friendly greeting wave with left arm
        this.customerNpc.leftArm.rotation.set(-1.55, 0, -0.32);
        this.customerNpc.leftForearm.rotation.set(-0.55 + Math.sin(t * 16) * 0.28, 0, 0);
        this.customerNpc.rightArm.rotation.set(0, 0, -0.08);
        this.customerNpc.rightForearm.rotation.set(-0.18, 0, 0);
      }

      if (this.animTimer >= 1.0) {
        this.deliveryPhase = 'PAYING_ANIM';
        this.animTimer = 0;
        if (gateHandle) {
          gateHandle.bellRing.scale.setScalar(1);
        }
        const isCard = this.activeOrder.paymentMethod === 'cartao';
        this.customerNpc.propCash.visible = !isCard;
        this.customerNpc.propCard.visible = isCard;
        this.playCustomerClip('pickup', 0.12, 1.15);
        this.customerNpc.leftArm.rotation.set(0, 0, 0.08);
        this.customerNpc.leftForearm.rotation.set(-0.18, 0, 0);
        this.customerNpc.rightArm.rotation.set(-0.95, 0, -0.08);
        this.customerNpc.rightForearm.rotation.set(-0.48, 0, 0);
        this.audio.playPayment(isCard);
        this.world.particles.spawnDeliveryConfetti(gateX, gy + 1.2, gateZ);
      }
    } else if (this.deliveryPhase === 'PAYING_ANIM') {
      if (this.customerMixer) {
        if (this.animTimer > 0.45) {
          this.playCustomerClip('idle', 0.18, 1.0);
        }
        this.customerMixer.update(dt);
      } else {
        this.customerNpc.leftLeg.rotation.set(0, 0, 0);
        this.customerNpc.leftShin.rotation.set(0.04, 0, 0);
        this.customerNpc.rightLeg.rotation.set(0, 0, 0);
        this.customerNpc.rightShin.rotation.set(0.04, 0, 0);
      }
      this.playerChar.rightArm.rotation.set(-0.92, 0, -0.08);
      this.playerChar.rightForearm.rotation.set(-0.45, 0, 0);

      if (this.animTimer >= 0.95) {
        this.completeActiveDelivery();
      }
    }

    // Keep vehicle grounded
    vInst.root.position.set(vState.x, vState.y, vState.z);
  }

  private ensureCustomerGlbForHouse(houseId: string): void {
    let hash = 0;
    for (let i = 0; i < houseId.length; i++) {
      hash = (hash * 31 + houseId.charCodeAt(i)) | 0;
    }
    const desiredId = PERSONAGEM_ASSET_IDS[Math.abs(hash) % PERSONAGEM_ASSET_IDS.length];
    if (this.activeCustomerGlbId === desiredId && this.customerMixer) return;
    if (!this.assetManager.isGlbReady(desiredId)) {
      // Zero procedural fallback: keep customer invisible until CC0 GLB finishes loading
      this.customerNpc.externalSlot.visible = false;
      this.customerNpc.proceduralGroup.visible = false;
      return;
    }
    const inst = this.assetManager.instantiate(desiredId);
    if (!inst) return;
    this.customerNpc.externalSlot.clear();
    this.customerNpc.externalSlot.add(inst.root);
    this.customerNpc.externalSlot.visible = true;
    this.customerNpc.proceduralGroup.visible = false;
    this.customerNpc.propCash.visible = false;
    this.customerNpc.propCard.visible = false;
    this.customerMixer = inst.mixer;
    this.customerActions = inst.actions;
    this.activeCustomerClip = '';
    this.activeCustomerGlbId = desiredId;
  }

  private playCustomerClip(key: string, fadeSec = 0.16, timeScale = 1.0): void {
    if (!this.customerMixer) return;
    const target =
      this.customerActions[key] ??
      this.customerActions['idle'] ??
      Object.values(this.customerActions)[0];
    if (!target) return;
    const targetName = target.getClip().name.toLowerCase();
    target.setEffectiveTimeScale(timeScale);
    if (this.activeCustomerClip === targetName) return;
    const prev = this.activeCustomerClip ? this.customerActions[this.activeCustomerClip] : undefined;
    if (prev && prev !== target) prev.fadeOut(fadeSec);
    target.enabled = true;
    target.setEffectiveWeight(1);
    target.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(fadeSec).play();
    this.activeCustomerClip = targetName;
  }

  private completeActiveDelivery(): void {
    const ord = this.activeOrder;
    if (!ord) return;

    const vState = this.ownedVehicles[this.activeVehicleId];
    let rem = ord.cylindersRequired;
    if (this.carryingOnFoot) {
      this.carryingOnFoot = false;
      rem--;
    }
    vState.loadedCylinders = Math.max(0, vState.loadedCylinders - rem);
    this.company.stockEmpty = Math.min(
      this.company.maxStock,
      this.company.stockEmpty + ord.cylindersRequired,
    );
    this.syncVehicleVisuals();

    // Calculate service quality stars (1..5) & speed/condition tip
    const timeRatio = ord.timeRemainingSec / Math.max(1, ord.timeLimitSec);
    let stars = 3;
    if (timeRatio > 0.45 && vState.health >= 85) stars = 5;
    else if (timeRatio > 0.2 && vState.health >= 65) stars = 4;
    else if (ord.timeRemainingSec <= 0) stars = 2;

    const tip = stars === 5 ? Math.round(ord.reward * 0.22) : stars === 4 ? Math.round(ord.reward * 0.1) : 0;
    const totalPay = ord.reward + tip;

    if (this.isMultiplayerSession && this.mpManager) {
      const nowSecMp = performance.now() / 1000;
      const elapsedMp = this.activeOrderStartTime > 0
        ? Math.max(1.0, nowSecMp - this.activeOrderStartTime)
        : Math.max(1.0, ord.timeLimitSec - ord.timeRemainingSec);
      const distMp = Math.max(10, this.activeOrderDistanceTraveled || ord.distanceMeters);

      void this.mpManager
        .completeOrder({
          orderId: ord.id,
          playerX: vState.x,
          playerZ: vState.z,
          tip,
          stars,
          elapsedSec: parseFloat(elapsedMp.toFixed(1)),
          distanceMeters: Math.round(distMp),
        })
        .then((res) => {
          if (!res.ok) {
            this.callbacks.onToast({
              title: 'Entrega rejeitada na validação',
              detail: res.error ?? 'Não foi possível validar o pagamento.',
              tone: 'danger',
            });
            return;
          }
          const payout = res.data?.payout ?? totalPay;
          const xp = res.data?.xp ?? ord.xpReward;
          this.money += payout;
          this.xp += xp;
          this.lastDeliverySummary = {
            clientName: ord.clientName,
            basePay: ord.reward,
            tip: Math.max(0, payout - ord.reward),
            stars,
            paymentMethod: ord.paymentMethod,
            xpEarned: xp,
          };
          this.callbacks.onToast({
            title: `Entrega validada! +R$ ${payout} (${stars}★)`,
            detail:
              this.mpState?.room?.settings.mode === 'cooperativo'
                ? `Soma adicionada ao caixa cooperativo da sala!`
                : `Pontos e ganhos registrados no placar da sala!`,
            tone: 'success',
          });
          this.pushHudSnapshot();
        });

      this.activeOrderStartTime = 0;
      this.activeOrderDistanceTraveled = 0;
      if (this.activeGateHouseId) {
        const gh = this.world.customerGates.get(this.activeGateHouseId);
        if (gh) {
          gh.pivot.rotation.y = 0;
          gh.bellRing.scale.setScalar(1);
        }
        this.activeGateHouseId = null;
      }
      this.customerNpc.root.visible = false;
      this.carryingOnFoot = false;
      this.playerChar.carriedCylinder.visible = false;
      this.playerChar.leftArm.rotation.set(0, 0, 0);
      this.playerChar.rightArm.rotation.set(0, 0, 0);
      this.playerChar.torsoGroup.position.y = 0.84;
      this.playerChar.torsoGroup.rotation.set(0, 0, 0);
      this.activeOrder = null;
      this.deliveryPhase = null;
      this.inVehicle = this.wasInVehicleBeforeAnim;
      this.audio.setRadioSuspended(this.mode !== 'PLAYING' || !this.inVehicle);
      this.playerX = vState.x;
      this.playerZ = vState.z;
      this.pushHudSnapshot();
      return;
    }

    this.money += totalPay;
    this.company.totalDeliveriesCompleted++;
    this.company.totalRevenue += totalPay;

    // Leaderboard & Personal Best Record calculation
    const nowSec = performance.now() / 1000;
    const rawElapsed = this.activeOrderStartTime > 0
      ? Math.max(1.0, nowSec - this.activeOrderStartTime)
      : Math.max(1.0, ord.timeLimitSec - ord.timeRemainingSec);
    const elapsedSec = parseFloat(rawElapsed.toFixed(1));

    const routeId = this.getRouteIdForOrder(ord);
    let route = this.leaderboard.routes[routeId];
    if (!route) {
      const propGold = Math.max(35, Math.round(ord.distanceMeters / 8 + 30));
      route = {
        routeId,
        routeName: ord.address || `Rota ${ord.districtName}`,
        fromDistrict: this.realCityActive ? 'Vista Alegre' : 'Centro',
        toDistrict: ord.districtName,
        targetTimeSec: Math.round(propGold * 1.15),
        goldTimeSec: propGold,
        silverTimeSec: Math.round(propGold * 1.28),
        bronzeTimeSec: Math.round(propGold * 1.6),
        bestTimeSec: null,
        bestSpeedKmh: 0,
        bestEarnings: 0,
        totalRuns: 0,
        medal: null,
      };
      this.leaderboard.routes[routeId] = route;
    }

    const previousBest = route.bestTimeSec;
    const isNewRecord = previousBest === null || elapsedSec < previousBest;
    const distTraveled = Math.max(10, this.activeOrderDistanceTraveled || ord.distanceMeters);
    const avgSpeed = elapsedSec > 0 ? (distTraveled / elapsedSec) * 3.6 : 32;
    const roundedAvgSpeed = parseFloat(Math.min(135, Math.max(5, avgSpeed)).toFixed(1));

    if (isNewRecord) {
      route.bestTimeSec = elapsedSec;
      route.bestTimeDate = Date.now();
      route.bestVehicleId = this.activeVehicleId;
      route.bestVehicleName = VEHICLE_SPECS[this.activeVehicleId].name;
    }
    route.bestSpeedKmh = Math.max(route.bestSpeedKmh, roundedAvgSpeed);
    route.bestEarnings = Math.max(route.bestEarnings, totalPay);
    route.totalRuns++;

    // Medal thresholds check
    if (elapsedSec <= route.goldTimeSec) {
      route.medal = 'gold';
    } else if (elapsedSec <= route.silverTimeSec && route.medal !== 'gold') {
      route.medal = 'silver';
    } else if (elapsedSec <= route.bronzeTimeSec && !route.medal) {
      route.medal = 'bronze';
    }

    // Log run in recent history
    this.leaderboard.recentRuns.unshift({
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      timestamp: Date.now(),
      routeName: route.routeName,
      routeId,
      clientName: ord.clientName,
      districtName: ord.districtName,
      timeSec: elapsedSec,
      distanceMeters: Math.round(distTraveled),
      averageSpeedKmh: roundedAvgSpeed,
      totalPay,
      tip,
      stars,
      vehicleName: VEHICLE_SPECS[this.activeVehicleId].name,
      vehicleId: this.activeVehicleId,
      isNewRecord,
    });
    if (this.leaderboard.recentRuns.length > 25) {
      this.leaderboard.recentRuns.pop();
    }

    // Update global leaderboard totals
    this.leaderboard.totalEarningsAllTime += totalPay;
    this.leaderboard.highestSinglePayout = Math.max(this.leaderboard.highestSinglePayout, totalPay);
    if (this.leaderboard.fastestOverallTimeSec === null || elapsedSec < this.leaderboard.fastestOverallTimeSec) {
      this.leaderboard.fastestOverallTimeSec = elapsedSec;
    }
    const allRoutes = Object.values(this.leaderboard.routes);
    this.leaderboard.totalGoldMedals = allRoutes.filter((r) => r.medal === 'gold').length;
    this.leaderboard.totalSilverMedals = allRoutes.filter((r) => r.medal === 'silver').length;
    this.leaderboard.totalBronzeMedals = allRoutes.filter((r) => r.medal === 'bronze').length;

    this.lastDeliverySummary = {
      clientName: ord.clientName,
      basePay: ord.reward,
      tip,
      stars,
      paymentMethod: ord.paymentMethod,
      xpEarned: ord.xpReward,
    };

    this.addXp(ord.xpReward);

    if (isNewRecord) {
      const diffStr = previousBest ? ` (-${(previousBest - elapsedSec).toFixed(1)}s)` : '';
      this.callbacks.onToast({
        title: `🏆 NOVO RECORDE PESSOAL!`,
        detail: `${route.routeName}: ${elapsedSec.toFixed(1)}s${diffStr} · ⚡ ${roundedAvgSpeed} km/h · +R$ ${totalPay}`,
        tone: 'success',
      });
      this.audio.playLevelUp();
    } else {
      this.callbacks.onToast({
        title: `Entrega concluída! +R$ ${totalPay} (${stars}★)`,
        detail: `${ord.clientName} pagou via ${ord.paymentMethod === 'dinheiro' ? 'Dinheiro' : 'Cartão'}${tip > 0 ? ` (+R$ ${tip} gorjeta!)` : ''}. Tempo: ${elapsedSec.toFixed(1)}s`,
        tone: 'success',
      });
    }

    this.activeOrderStartTime = 0;
    this.activeOrderDistanceTraveled = 0;

    if (this.weather === 'chuva') {
      this.rainDeliveriesCount++;
    }
    if (ord.district === 'morro') {
      this.morroDeliveriesCount++;
    }
    this.checkAchievements('delivery');

    if (this.activeGateHouseId) {
      const gh = this.world.customerGates.get(this.activeGateHouseId);
      if (gh) {
        gh.pivot.rotation.y = 0;
        gh.bellRing.scale.setScalar(1);
      }
      this.activeGateHouseId = null;
    }

    this.customerNpc.root.visible = false;
    this.carryingOnFoot = false;
    this.playerChar.carriedCylinder.visible = false;
    this.playerChar.leftArm.rotation.set(0, 0, 0);
    this.playerChar.rightArm.rotation.set(0, 0, 0);
    this.playerChar.torsoGroup.position.y = 0.84;
    this.playerChar.torsoGroup.rotation.set(0, 0, 0);
    this.activeOrder = null;
    this.deliveryPhase = null;
    this.inVehicle = this.wasInVehicleBeforeAnim;
    this.audio.setRadioSuspended(this.mode !== 'PLAYING' || !this.inVehicle);
    this.playerX = vState.x;
    this.playerZ = vState.z;

    if (this.autopilotActive && !this.autopilotStats.finished) {
      const st = this.autopilotStats;
      st.finished = true;
      const elapsed = (performance.now() / 1000 - st.startTime).toFixed(1);
      const avgFps = st.fpsSamples > 0 ? Math.round(st.fpsSum / st.fpsSamples) : this.currentFps;
      console.log(
        `[Autopilot] ENTREGA OK em ${elapsed}s | ponte=${st.crossedBridge ? 'SIM' : 'NÃO'} streets=${st.streets.size} [${Array.from(st.streets).join(', ')}] collisions=${st.collisions} stuck=${st.stuckEvents} avgFps=${avgFps} minFps=${st.fpsMin === 999 ? avgFps : st.fpsMin}`,
      );
    }

    this.refreshAvailableOrders();
    this.saveToStorage();
    this.pushHudSnapshot();
  }

  private addXp(amount: number): void {
    this.xp += amount;
    for (let i = PROGRESSION_LEVELS.length - 1; i >= 0; i--) {
      const lv = PROGRESSION_LEVELS[i];
      if (this.xp >= lv.minXp && this.level < lv.level) {
        this.level = lv.level;
        this.audio.playLevelUp();
        this.callbacks.onLevelUp(lv.level, lv.title, lv.perkDescription);
        break;
      }
    }
  }

  private updateCompanyEconomy(dt: number): void {
    const hiredEmps = this.company.employees.filter((e) => e.hired);
    const ownedBranches = this.company.branches.filter((b) => b.owned);
    if (hiredEmps.length === 0 && ownedBranches.length === 0) return;

    this.companyCycleTimer += dt;
    if (this.companyCycleTimer >= 25) {
      this.companyCycleTimer = 0;
      const empProfit = hiredEmps.reduce((sum, e) => sum + e.dailyNetProfit, 0);
      const branchProfit = ownedBranches.reduce((sum, b) => sum + b.dailyIncome, 0);
      const total = empProfit + branchProfit;
      if (total > 0) {
        this.money += total;
        this.company.lastCycleProfit = total;
        this.company.totalRevenue += total;
        this.company.totalDeliveriesCompleted += hiredEmps.length;
        this.callbacks.onToast({
          title: `Lucro da Distribuidora: +R$ ${total}`,
          detail: `${hiredEmps.length} motorista(s) e ${ownedBranches.length} filial(is) em operação.`,
          tone: 'success',
        });
      }
    }
  }

  private updateRandomEvents(dt: number): void {
    if (this.activeEventTimer > 0) {
      this.activeEventTimer -= dt;
      if (this.activeEventTimer <= 0) {
        this.activeEvent = 'none';
      }
      return;
    }

    // Trigger occasional dynamic Brazilian city events every ~75s
    if (Math.random() < dt * 0.012 && this.company.totalDeliveriesCompleted >= 1) {
      const roll = Math.random();
      if (roll < 0.35) {
        this.activeEvent = 'chuva_forte';
        this.weather = 'chuva';
        this.weatherTimer = 65;
        this.activeEventTimer = 65;
        this.callbacks.onToast({
          title: 'Evento: Chuva Forte na Cidade!',
          detail: 'Pistas escorregadias, mas todas as entregas pagam +35% de bônus!',
          tone: 'warning',
        });
      } else if (roll < 0.7) {
        this.activeEvent = 'transito_intenso';
        this.activeEventTimer = 55;
        this.callbacks.onToast({
          title: 'Evento: Horário de Pico!',
          detail: 'Trânsito intenso nas avenidas principais — use vielas ou buzine!',
          tone: 'info',
        });
      } else {
        this.activeEvent = 'pico_pedidos';
        this.activeEventTimer = 50;
        this.refreshAvailableOrders();
        this.callbacks.onToast({
          title: 'Evento: Alta Demanda de Gás!',
          detail: 'Novos pedidos urgentes chegaram no seu celular!',
          tone: 'success',
        });
      }
    }
  }

  private updateDayNightAndWeather(dt: number): void {
    // Advance game clock realistically (~27 game minutes per real minute)
    this.gameTimeMinutes += dt * 0.45;
    if (this.gameTimeMinutes >= 1440) {
      this.gameTimeMinutes -= 1440;
      this.dayCount++;
    }

    // Weather cycle
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      this.weatherTimer = 85 + Math.random() * 55;
      const r = Math.random();
      this.weather = r < 0.58 ? 'ensolarado' : r < 0.82 ? 'nublado' : 'chuva';
    }

    // Sun & Sky interpolation
    const hour = this.gameTimeMinutes / 60;
    const sunAngle = ((hour - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(sunAngle) * 145;
    const sunX = Math.cos(sunAngle) * 120;

    // Texel-snap shadow target so dynamic sun shadows never shimmer while riding
    const shadowHalfExtent = 85;
    const texelSize = (shadowHalfExtent * 2) / Math.max(512, this.lastShadowMapSize);
    const snapX = Math.round(this.playerX / texelSize) * texelSize;
    const snapZ = Math.round(this.playerZ / texelSize) * texelSize;

    // Night factor: 0 = bright morning/day (including 06:42!), 1 = full midnight
    const nightFactor = THREE.MathUtils.clamp(1 - (sunY + 26) / 56, 0, 1);
    const sunsetFactor = Math.exp(-Math.pow((sunY - 12) / 26, 2)) * (1 - nightFactor * 0.45);
    // Keep sun elevated enough at early morning/dawn so ground and roads always read clearly
    const effectiveSunY = THREE.MathUtils.lerp(Math.max(48, sunY), 28, nightFactor);
    this.sunLight.position.set(snapX + sunX, effectiveSunY, snapZ + 65);
    this.sunLight.target.position.set(snapX, 0, snapZ);

    const daySky = this.weather === 'chuva' ? 0xb4c4d4 : this.weather === 'nublado' ? 0x9fb2c7 : 0x7dd3fc;
    const nightSky = 0x162447;
    const sunsetSky = 0xf59e42;

    const skyCol = new THREE.Color(daySky)
      .lerp(new THREE.Color(sunsetSky), sunsetFactor * 0.42)
      .lerp(new THREE.Color(nightSky), nightFactor);

    const targetSmog = this.realCityActive ? 0 : getSmogFactorAt(this.playerX, this.playerZ);
    this.currentSmog = THREE.MathUtils.damp(this.currentSmog, targetSmog, 2.8, dt);

    const baseFogDensity = this.weather === 'chuva' ? 0.0032 : 0.0014;
    this.fog.density = baseFogDensity + this.currentSmog * 0.0028;

    // Atmospheric industrial diesel / sodium smog color blend
    const smogDay = new THREE.Color(0xb3a898);
    const smogSunset = new THREE.Color(0xc28254);
    const smogNight = new THREE.Color(0x38322a);
    const targetSmogCol = smogDay.clone().lerp(smogSunset, sunsetFactor * 0.7).lerp(smogNight, nightFactor);

    (this.scene.background as THREE.Color).copy(skyCol).lerp(targetSmogCol, this.currentSmog * 0.45);
    this.fog.color.copy(skyCol).lerp(targetSmogCol, this.currentSmog * 0.78);
    if (this.scene.fog && this.scene.fog !== this.fog && 'color' in this.scene.fog) {
      (this.scene.fog as THREE.Fog).color.copy(skyCol);
    }

    this.currentNightFactor = nightFactor;
    this.renderElapsed += dt;

    // Warm sun / amber golden-hour vs cool blue shadows lighting contrast (always bright & readable)
    if (this.cinematicMode) {
      this.sunLight.color
        .copy(_sunDayCol)
        .lerp(_sunSunsetCol, sunsetFactor * 0.52)
        .lerp(_sunNightCol, nightFactor);
      this.hemiLight.color
        .copy(_hemiDaySkyCol)
        .lerp(_hemiNightSkyCol, nightFactor);
      this.hemiLight.groundColor
        .copy(_hemiDayGroundCol)
        .lerp(_hemiNightGroundCol, nightFactor);
      this.sunLight.intensity = THREE.MathUtils.lerp(
        this.weather === 'chuva' ? 1.55 : 2.15,
        0.65,
        nightFactor,
      );
      this.hemiLight.intensity = THREE.MathUtils.lerp(
        this.weather === 'chuva' ? 1.25 : 1.08,
        0.58,
        nightFactor,
      );
      this.ambientLight.intensity = THREE.MathUtils.lerp(
        this.weather === 'chuva' ? 0.46 : 0.36,
        0.26,
        nightFactor,
      );
    } else {
      this.sunLight.color.setHex(0xfffbeb);
      this.hemiLight.color.setHex(0xcce8ff);
      this.hemiLight.groundColor.setHex(0x7c8276);
      this.sunLight.intensity = THREE.MathUtils.lerp(
        this.weather === 'chuva' ? 1.45 : 1.95,
        0.58,
        nightFactor,
      );
      this.hemiLight.intensity = THREE.MathUtils.lerp(
        this.weather === 'chuva' ? 1.22 : 1.12,
        0.56,
        nightFactor,
      );
      this.ambientLight.intensity = THREE.MathUtils.lerp(
        this.weather === 'chuva' ? 0.45 : 0.38,
        0.26,
        nightFactor,
      );
    }

    // Update sky dome & GLSL mirror-reflective river
    _sunDir.set(sunX, Math.max(24, sunY), 65).normalize();
    _skyZenithCol
      .setHex(this.weather === 'chuva' ? 0x94a6b8 : this.weather === 'nublado' ? 0x6c8299 : 0x1b4d89)
      .lerp(new THREE.Color(0x132240), nightFactor);
    _skyHorizonCol.copy(skyCol).lerp(targetSmogCol, this.currentSmog * 0.45);
    this.world.updateCinematicEnvironment(
      this.camera.position,
      this.renderElapsed,
      nightFactor,
      sunsetFactor,
      this.weather === 'chuva' ? 1 : 0,
      _sunDir,
      _skyZenithCol,
      _skyHorizonCol,
    );

    // 5. LUZ BASEADA EM IMAGEM (IBL): regenerate procedural PMREM sky when regime changes
    if (!this.isSoftwareGl && this.cinematicMode) {
      const nextRegime: EnvironmentRegime =
        this.weather === 'chuva'
          ? 'rain'
          : nightFactor > 0.58
            ? 'night'
            : sunsetFactor > 0.42
              ? 'sunset'
              : 'day';
      if (nextRegime !== this.currentEnvRegime) {
        this.currentEnvRegime = nextRegime;
        const oldEnv = this.cinematicEnvTex;
        this.cinematicEnvTex = createCinematicEnvironment(this.renderer, nextRegime);
        this.scene.environment = this.cinematicEnvTex;
        oldEnv?.dispose();
      }
    }

    // 11. Adaptive HDR tone mapping exposure (bright crisp morning/day, legible night streets)
    if (this.cinematicMode) {
      const targetExposure = THREE.MathUtils.lerp(
        this.weather === 'chuva' ? 1.12 : 1.14,
        1.28,
        nightFactor,
      ) + sunsetFactor * 0.06;
      this.renderer.toneMappingExposure = THREE.MathUtils.lerp(
        this.renderer.toneMappingExposure,
        targetExposure,
        Math.min(1, dt * 3.0),
      );
    }

    // Sync Color Grading, HDR Bloom & Motion Blur uniforms
    if (this.gradePass) {
      this.gradePass.uniforms.uStrength.value = this.cinematicMode ? 1.0 : 0.0;
      this.gradePass.uniforms.uNightFactor.value = nightFactor;
      this.gradePass.uniforms.uSunsetFactor.value = sunsetFactor;
    }
    if (this.bloomPass) {
      const eff = this.getEffectiveGraphics();
      this.bloomPass.enabled = this.cinematicMode && eff.bloom;
      this.bloomPass.strength = THREE.MathUtils.lerp(
        this.weather === 'chuva' ? 0.22 : 0.14,
        0.34,
        nightFactor,
      );
    }
    if (this.motionBlurPass) {
      const eff = this.getEffectiveGraphics();
      const speedKmh = Math.abs(this.speedMs) * 3.6;
      const targetBlur =
        this.cinematicMode && eff.motionBlur && this.inVehicle && speedKmh > 30
          ? THREE.MathUtils.clamp((speedKmh - 30) / 85, 0, 1) * 0.34
          : 0.0;
      this.motionBlurPass.enabled = targetBlur > 0.002;
      this.motionBlurPass.uniforms.uBlurStrength.value = THREE.MathUtils.lerp(
        this.motionBlurPass.uniforms.uBlurStrength.value,
        targetBlur,
        Math.min(1, dt * 8.0),
      );
    }

    // Vehicle headlights & volumetric beam cones at dusk/night or rain
    const vInst = this.vehicleMeshes[this.activeVehicleId];
    if (vInst) {
      const lightsOn = nightFactor > 0.35 || this.weather === 'chuva';
      const eff = this.getEffectiveGraphics();
      vInst.headlightBeam.intensity = lightsOn ? 4.2 : 0;
      if (vInst.headlightConeMesh && vInst.headlightConeMat) {
        const showCone = lightsOn && this.cinematicMode && eff.volumetricLight;
        vInst.headlightConeMesh.visible = showCone;
        vInst.headlightConeMat.uniforms.uOpacity.value = showCone
          ? THREE.MathUtils.lerp(0.14, 0.34, nightFactor)
          : 0;
      }
    }

    const isRealAsphalt = this.realCityActive
      ? (x: number, z: number): boolean => {
          const rg = this.realCityManager?.roadGraph;
          if (!rg?.projectToNearestSegment) return false;
          const proj = rg.projectToNearestSegment(x, z, false);
          return Boolean(proj && proj.dist <= (proj.seg?.width ?? 6) * 0.48);
        }
      : undefined;
    this.world.updateWeatherVisuals(
      this.weather === 'chuva',
      nightFactor,
      dt,
      this.camera.position,
      this.currentSmog,
      !this.bypassPostProcess,
      isRealAsphalt,
    );
  }

  private updateTraffic(dt: number): void {
    if (this.realCityActive || this.trafficEdges.length === 0) return;
    const rushMult = this.activeEvent === 'transito_intenso' ? 0.72 : 1.0;
    const blinkOn = Math.sin(performance.now() * 0.018) > 0;

    for (let i = 0; i < this.trafficAgents.length; i++) {
      const ag = this.trafficAgents[i];
      const edge = this.trafficEdges[ag.edgeIndex];

      if (ag.stunTimer > 0) {
        ag.stunTimer = Math.max(0, ag.stunTimer - dt);
      }

      let targetSpeed = ag.stunTimer > 0 ? 0 : ag.maxSpeed * rushMult;

      // 1. Check distance to player if player is ahead in this lane or crossing path
      const toPlayerX = this.playerX - ag.x;
      const toPlayerZ = this.playerZ - ag.z;
      const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);
      if (distToPlayer < 18) {
        const fwdDot = (toPlayerX * edge.dirX + toPlayerZ * edge.dirZ) / (distToPlayer || 1);
        const lateral = Math.abs(-toPlayerX * edge.dirZ + toPlayerZ * edge.dirX);
        if (fwdDot > 0.25 && lateral < ag.width * 1.45) {
          if (distToPlayer < 9.5) targetSpeed = 0;
          else targetSpeed = Math.min(targetSpeed, ag.maxSpeed * 0.35);
        }
      }

      // 2. Car-following AI: maintain safe gap behind slower/stopped traffic ahead
      for (let j = 0; j < this.trafficAgents.length; j++) {
        if (i === j) continue;
        const other = this.trafficAgents[j];
        const dx = other.x - ag.x;
        const dz = other.z - ag.z;
        const d = Math.hypot(dx, dz);
        if (d < 13.5) {
          const fwdDot = (dx * edge.dirX + dz * edge.dirZ) / (d || 1);
          const lateral = Math.abs(-dx * edge.dirZ + dz * edge.dirX);
          if (fwdDot > 0.55 && lateral < ag.width * 1.05) {
            const minGap = (ag.length + other.length) * 0.5 + 3.2;
            if (d < minGap) {
              targetSpeed = 0;
            } else {
              targetSpeed = Math.min(targetSpeed, other.speed * 0.9);
            }
          }
        }
      }

      // 3. Obey controlled traffic lights (semáforos) at intersections
      if (ag.speed > 0.05 || targetSpeed > 0) {
        const sig = this.world.getTrafficSignal(ag.x, ag.z, edge.dirX, edge.dirZ);
        if (sig === 'red' || sig === 'yellow') {
          targetSpeed = 0;
        }
      }

      const accelRate = targetSpeed < ag.speed ? 7.5 : 3.6;
      ag.speed = THREE.MathUtils.damp(ag.speed, targetSpeed, accelRate, dt);
      ag.t += (ag.speed * dt) / edge.len;

      // Recast-equiv. stuck-agent detection & discrete A* reroute recovery
      const expectedMoving = targetSpeed > 0.6 && ag.stunTimer <= 0;
      if (this.stuckTracker.checkStuck(`car_${i}`, ag.x, ag.z, expectedMoving, dt)) {
        const startId = this.navGraph.getNearestNodeId(ag.x, ag.z);
        const goalId = this.navGraph.getNearestNodeId(
          ag.x > 0 ? -50 : 50,
          ag.z > 0 ? -60 : 40,
        );
        const aStarPath = startId && goalId ? this.navGraph.findPath(startId, goalId) : [];
        const allCandidates = this.outgoingEdgesByNode.get(edge.toNode);
        if (aStarPath.length >= 2 && allCandidates && allCandidates.length > 0) {
          const nextNodeId = aStarPath[1];
          const preferred = allCandidates.find(
            (idx) => this.trafficEdges[idx].toNode === nextNodeId,
          );
          ag.edgeIndex =
            preferred !== undefined
              ? preferred
              : allCandidates[Math.floor(Math.random() * allCandidates.length)];
          ag.t = 0.08;
        } else if (allCandidates && allCandidates.length > 0) {
          ag.edgeIndex = allCandidates[Math.floor(Math.random() * allCandidates.length)];
          ag.t = 0.08;
        } else {
          ag.t = Math.min(0.95, ag.t + 0.12);
        }
      }

      // Intersection navigation when reaching the end of current road segment
      if (ag.t >= 1) {
        const candidates = this.outgoingEdgesByNode.get(edge.toNode);
        let nextIdx = ag.edgeIndex;
        if (candidates && candidates.length > 0) {
          const nonUturn = candidates.filter((idx) => {
            const cand = this.trafficEdges[idx];
            const dot = cand.dirX * edge.dirX + cand.dirZ * edge.dirZ;
            return !cand.isDepotSpur && dot > -0.7;
          });
          const pool = nonUturn.length > 0 ? nonUturn : candidates;
          // Weight straight continuation higher than 90-deg turns
          const weighted: number[] = [];
          pool.forEach((idx) => {
            const cand = this.trafficEdges[idx];
            const dot = cand.dirX * edge.dirX + cand.dirZ * edge.dirZ;
            const w = dot > 0.7 ? 3 : 2;
            for (let k = 0; k < w; k++) weighted.push(idx);
          });
          nextIdx = weighted[Math.floor(Math.random() * weighted.length)];
        }
        ag.edgeIndex = nextIdx;
        ag.t = 0;
      }

      const curEdge = this.trafficEdges[ag.edgeIndex];
      const rightX = -curEdge.dirZ;
      const rightZ = curEdge.dirX;
      const laneOffset = curEdge.width * 0.24;

      ag.x = curEdge.x1 + (curEdge.x2 - curEdge.x1) * ag.t + rightX * laneOffset;
      ag.z = curEdge.z1 + (curEdge.z2 - curEdge.z1) * ag.t + rightZ * laneOffset;

      // Smoothly interpolate vehicle heading into turns at intersections
      const targetYaw = Math.atan2(curEdge.dirX, curEdge.dirZ);
      let yawDiff = targetYaw - ag.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      ag.prevYaw = ag.yaw;
      ag.yaw += yawDiff * Math.min(1, dt * 8.5);
      const steerApprox = THREE.MathUtils.clamp(yawDiff * 1.4, -0.45, 0.45);

      const distToCam = Math.hypot(
        ag.x - this.camera.position.x,
        ag.z - this.camera.position.z,
      );
      const eff = this.getEffectiveGraphics();
      const activeTier =
        this.graphicsSettings.preset === 'auto' ? this.autoTier : this.graphicsSettings.preset;
      const maxTrafficDist = activeTier === 'low' || this.isSoftwareGl ? 245 : 350;
      const inRange = distToCam <= maxTrafficDist;
      if (ag.mesh.visible !== inRange) {
        ag.mesh.visible = inRange;
      }
      if (!inRange) continue;

      const gy = groundHeightAt(ag.x, ag.z);
      ag.mesh.position.set(ag.x, gy, ag.z);
      ag.mesh.rotation.set(0, ag.yaw, 0);

      // Dynamic brake, hazard & night headlight beams (procedural + rigged GLB materials)
      const isBraking = targetSpeed < ag.speed - 0.6 || ag.speed < 0.8;
      const tlEmissive =
        ag.stunTimer > 0
          ? blinkOn
            ? 2.6
            : 0.2
          : isBraking
            ? 2.6
            : THREE.MathUtils.lerp(0.45, 1.45, this.currentNightFactor);
      ag.taillightMat.emissiveIntensity = tlEmissive;
      if (ag.glbTaillightMat) {
        ag.glbTaillightMat.emissiveIntensity = tlEmissive;
      }

      const lightsOn = this.currentNightFactor > 0.28 || this.weather === 'chuva';
      const hlEmissive = lightsOn
        ? THREE.MathUtils.lerp(1.4, 3.0, this.currentNightFactor)
        : 0.45;
      ag.headlightMat.emissiveIntensity = hlEmissive;
      if (ag.glbHeadlightMat) {
        ag.glbHeadlightMat.emissiveIntensity = hlEmissive;
      }

      if (ag.headlightConeMat) {
        ag.headlightConeMat.opacity =
          this.cinematicMode && lightsOn && eff.volumetricLight
            ? THREE.MathUtils.lerp(0.18, 0.52, this.currentNightFactor)
            : 0;
      }

      ag.wheelSpin += (ag.speed * dt) / Math.max(0.25, ag.wheelRadius);
      if (ag.kitApplied && ag.glbWheels.length > 0) {
        ag.glbWheels.forEach((gw) => {
          gw.rotation.x = ag.wheelSpin;
        });
        ag.glbFrontWheels.forEach((gfw) => {
          gfw.rotation.y = steerApprox;
        });
      } else {
        ag.wheels.forEach((w) => {
          w.rotation.x = ag.wheelSpin;
        });
      }
    }
  }

  private pointToSegmentDist(
    px: number,
    pz: number,
    seg: { x1: number; z1: number; x2: number; z2: number },
  ): number {
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq === 0) return Math.hypot(px - seg.x1, pz - seg.z1);
    const t = Math.max(0, Math.min(1, ((px - seg.x1) * dx + (pz - seg.z1) * dz) / lenSq));
    const projX = seg.x1 + t * dx;
    const projZ = seg.z1 + t * dz;
    return Math.hypot(px - projX, pz - projZ);
  }

  private playPedestrianClip(
    ped: PedestrianAgent,
    key: string,
    fadeSec = 0.2,
    timeScale = 1.0,
    loopOnce = false,
  ): void {
    if (!ped.mixer) return;
    const target =
      ped.actions[key] ?? ped.actions['idle'] ?? Object.values(ped.actions)[0];
    if (!target) return;
    const targetName = target.getClip().name.toLowerCase();
    target.setEffectiveTimeScale(timeScale);
    if (ped.activeClip === targetName) return;

    const prev = ped.activeClip ? ped.actions[ped.activeClip] : undefined;
    if (prev && prev !== target) {
      prev.fadeOut(fadeSec);
    }
    target.enabled = true;
    target.setEffectiveWeight(1);
    target.reset();
    if (loopOnce) {
      target.setLoop(THREE.LoopOnce, 1);
      target.clampWhenFinished = true;
    } else {
      target.setLoop(THREE.LoopRepeat, Infinity);
      target.clampWhenFinished = false;
    }
    target.fadeIn(fadeSec).play();
    ped.activeClip = targetName;
  }

  private updatePedestrians(dt: number): void {
    if (this.realCityActive || this.pedestrians.length === 0) return;

    const roadMap = new Map<string, (typeof ROAD_SEGMENTS)[0]>();
    ROAD_SEGMENTS.forEach((s) => roadMap.set(s.id, s));

    const playerSpeed = Math.abs(this.speedMs);
    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;
    const camDirX = -Math.sin(this.camera.rotation.y);
    const camDirZ = -Math.cos(this.camera.rotation.y);

    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i];
      const seg = roadMap.get(ped.roadSegId);
      if (!seg) continue;

      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz) || 1;
      const dirX = dx / len;
      const dirZ = dz / len;
      const laneOffset = seg.width * 0.5 + 1.15;

      // Distance to player
      const toPlayerX = this.playerX - ped.x;
      const toPlayerZ = this.playerZ - ped.z;
      const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);

      // 1. Vehicle scare reaction: if vehicle rushes dangerously close (< 6.2m at > 14 km/h), flee running!
      if (
        this.inVehicle &&
        distToPlayer < 6.2 &&
        playerSpeed > 3.8 &&
        ped.state !== 'fleeing' &&
        ped.state !== 'knocked_down'
      ) {
        if (ped.state === 'sitting' && ped.benchTarget) {
          this.occupiedBenchIndices.delete(ped.benchTarget.index);
          ped.benchTarget = undefined;
        }
        ped.state = 'fleeing';
        ped.startleTimer = 2.0;
        const awayLen = distToPlayer || 1;
        ped.fleeDirX = (ped.x - this.playerX) / awayLen;
        ped.fleeDirZ = (ped.z - this.playerZ) / awayLen;
      }

      // 1b. Physical pedestrian bump, knockdown fall & recovery with vehicle or player
      const minPedDist = this.inVehicle ? 1.45 : 0.85;
      if (distToPlayer < minPedDist) {
        const bumpDirX = (ped.x - this.playerX) / (distToPlayer || 1);
        const bumpDirZ = (ped.z - this.playerZ) / (distToPlayer || 1);
        const pushMag = minPedDist - distToPlayer;
        ped.x += bumpDirX * pushMag * 0.95;
        ped.z += bumpDirZ * pushMag * 0.95;
        ped.speed = 0;

        if (ped.benchTarget) {
          this.occupiedBenchIndices.delete(ped.benchTarget.index);
          ped.benchTarget = undefined;
        }

        if (this.inVehicle && playerSpeed > 4.2 && ped.state !== 'knocked_down') {
          // Heavy vehicle hit -> brief knockdown fall & recovery
          ped.state = 'knocked_down';
          ped.knockdownTimer = 2.8;
          this.speedMs *= 0.82;
          this.cameraShake = Math.min(0.24, this.cameraShake + 0.09);
          this.audio.playHorn(VEHICLE_SPECS[this.activeVehicleId].isMoto);
        } else if (ped.state !== 'knocked_down') {
          ped.state = 'startled';
          ped.startleTimer = 2.2;
          if (this.inVehicle && playerSpeed > 2.0) {
            this.speedMs *= 0.88;
            this.cameraShake = Math.min(0.2, this.cameraShake + 0.07);
            this.audio.playHorn(VEHICLE_SPECS[this.activeVehicleId].isMoto);
          }
        }
      }

      // 2. State Machine
      if (ped.state === 'knocked_down') {
        ped.knockdownTimer = (ped.knockdownTimer ?? 0) - dt;
        ped.speed = 0;
        const kt = ped.knockdownTimer;
        if (ped.glbApplied && ped.mixer) {
          if (kt > 0.9) {
            this.playPedestrianClip(ped, 'death', 0.1, 1.35, true);
          } else {
            this.playPedestrianClip(ped, 'standup', 0.18, 1.2, true);
          }
        } else {
          // Procedural fallback tumble & stand-up
          const lieTarget = kt > 0.7 ? -1.48 : 0;
          ped.torsoGroup.rotation.x = THREE.MathUtils.damp(ped.torsoGroup.rotation.x, lieTarget, 8, dt);
          ped.torsoGroup.position.y = THREE.MathUtils.damp(
            ped.torsoGroup.position.y,
            kt > 0.7 ? 0.24 : 0.82,
            8,
            dt,
          );
          ped.leftArm.rotation.x = THREE.MathUtils.damp(ped.leftArm.rotation.x, kt > 0.7 ? -0.9 : 0, 8, dt);
          ped.rightArm.rotation.x = THREE.MathUtils.damp(ped.rightArm.rotation.x, kt > 0.7 ? -0.9 : 0, 8, dt);
          ped.leftLeg.rotation.x = THREE.MathUtils.damp(ped.leftLeg.rotation.x, 0, 8, dt);
          ped.rightLeg.rotation.x = THREE.MathUtils.damp(ped.rightLeg.rotation.x, 0, 8, dt);
        }
        if (kt <= 0) {
          ped.torsoGroup.rotation.x = 0;
          ped.torsoGroup.position.y = 0.82;
          ped.state = 'walking';
          ped.speed = ped.baseSpeed;
        }
      } else if (ped.state === 'fleeing') {
        ped.startleTimer -= dt;
        ped.speed = ped.baseSpeed * 2.25;
        const fdx = ped.fleeDirX ?? 0;
        const fdz = ped.fleeDirZ ?? 1;
        ped.x += fdx * ped.speed * dt;
        ped.z += fdz * ped.speed * dt;
        ped.targetYaw = Math.atan2(fdx, fdz);
        if (ped.startleTimer <= 0) {
          ped.state = 'walking';
          ped.speed = ped.baseSpeed;
        }
      } else if (ped.state === 'startled') {
        ped.startleTimer -= dt;
        ped.speed = 0;
        // Turn head and body to look toward the vehicle threat
        const lookAngle = Math.atan2(this.playerX - ped.x, this.playerZ - ped.z);
        let lookDiff = lookAngle - ped.yaw;
        while (lookDiff > Math.PI) lookDiff -= Math.PI * 2;
        while (lookDiff < -Math.PI) lookDiff += Math.PI * 2;
        ped.headLookYaw = THREE.MathUtils.clamp(lookDiff, -0.9, 0.9);

        if (!ped.glbApplied) {
          ped.leftArm.rotation.z = -0.55;
          ped.rightArm.rotation.z = 0.55;
          ped.leftArm.rotation.x = -0.35;
          ped.rightArm.rotation.x = -0.35;
          ped.leftLeg.rotation.x = 0;
          ped.rightLeg.rotation.x = 0;
        }

        if (ped.startleTimer <= 0) {
          ped.state = 'walking';
          ped.speed = ped.baseSpeed;
          ped.headLookYaw = 0;
        }
      } else if (ped.state === 'walking_to_bench' && ped.benchTarget) {
        const bx = ped.benchTarget.x;
        const bz = ped.benchTarget.z;
        const distB = Math.hypot(bx - ped.x, bz - ped.z);
        ped.speed = ped.baseSpeed;
        if (distB > 0.35) {
          const ux = (bx - ped.x) / distB;
          const uz = (bz - ped.z) / distB;
          ped.x += ux * ped.speed * dt;
          ped.z += uz * ped.speed * dt;
          ped.targetYaw = Math.atan2(ux, uz);
        } else {
          ped.state = 'sitting';
          ped.speed = 0;
          ped.x = bx;
          ped.z = bz;
          ped.targetYaw = ped.benchTarget.yaw;
          ped.benchTarget.sitTimer = 6 + Math.random() * 5;
        }
      } else if (ped.state === 'sitting' && ped.benchTarget) {
        ped.speed = 0;
        ped.targetYaw = ped.benchTarget.yaw;
        ped.benchTarget.sitTimer -= dt;
        if (ped.benchTarget.sitTimer <= 0) {
          this.occupiedBenchIndices.delete(ped.benchTarget.index);
          ped.benchTarget = undefined;
          ped.state = 'walking';
          ped.speed = ped.baseSpeed;
        }
      } else if (ped.state === 'walking') {
        ped.speed = ped.baseSpeed;
        ped.t += (ped.dir * ped.speed * dt) / len;

        // Sidewalk position
        const normPerpX = -dirZ * ped.side;
        const normPerpZ = dirX * ped.side;
        let nextX = seg.x1 + dx * ped.t + normPerpX * laneOffset;
        let nextZ = seg.z1 + dz * ped.t + normPerpZ * laneOffset;

        // Light obstacle & player avoidance on sidewalk (trees/poles/parked vehicles)
        this.world.spatialGrid.queryNear(nextX, nextZ, 1.4, this.nearAabbs, this.nearCircles);
        for (let c = 0; c < this.nearCircles.length; c++) {
          const cc = this.nearCircles[c];
          const cdx = nextX - cc.x;
          const cdz = nextZ - cc.z;
          const cd = Math.hypot(cdx, cdz);
          const minR = cc.radius + 0.42;
          if (cd < minR && cd > 0.001) {
            nextX += (cdx / cd) * (minR - cd);
            nextZ += (cdz / cd) * (minR - cd);
          }
        }
        if (distToPlayer < 2.4 && distToPlayer > 0.1) {
          const pxPush = (nextX - this.playerX) / distToPlayer;
          const pzPush = (nextZ - this.playerZ) / distToPlayer;
          nextX += pxPush * (2.4 - distToPlayer) * 0.45;
          nextZ += pzPush * (2.4 - distToPlayer) * 0.45;
        }

        ped.x = nextX;
        ped.z = nextZ;
        ped.targetYaw = Math.atan2(dirX * ped.dir, dirZ * ped.dir);

        // Occasional bench rest at Praça da Matriz when passing nearby with SitDown clip ready
        if (ped.glbApplied && this.world.plazaBenches.length > 0 && Math.random() < dt * 0.08) {
          for (let bi = 0; bi < this.world.plazaBenches.length; bi++) {
            if (this.occupiedBenchIndices.has(bi)) continue;
            const bench = this.world.plazaBenches[bi];
            if (Math.hypot(bench.x - ped.x, bench.z - ped.z) < 22) {
              this.occupiedBenchIndices.add(bi);
              ped.state = 'walking_to_bench';
              ped.benchTarget = { index: bi, x: bench.x, z: bench.z, yaw: bench.yaw, sitTimer: 7 };
              break;
            }
          }
        }

        // Periodic decision to cross street
        ped.crossDecisionTimer -= dt;
        if (ped.state === 'walking' && ped.crossDecisionTimer <= 0) {
          ped.crossDecisionTimer = 14 + Math.random() * 22;
          if (seg.width <= 12 && ped.t > 0.18 && ped.t < 0.82 && Math.random() < 0.45) {
            ped.state = 'waiting_to_cross';
            ped.waitTime = 1.3 + Math.random() * 0.9;
            ped.speed = 0;
            ped.targetYaw = Math.atan2(-normPerpX, -normPerpZ);
          }
        }

        // Reaching the end of the road segment
        if (ped.t <= 0.03 || ped.t >= 0.97) {
          const currentX = seg.x1 + dx * ped.t;
          const currentZ = seg.z1 + dz * ped.t;
          const connecting = ROAD_SEGMENTS.filter(
            (other) =>
              other.id !== seg.id &&
              other.hasSidewalk &&
              this.pointToSegmentDist(currentX, currentZ, other) < 8.0,
          );

          if (connecting.length > 0 && Math.random() < 0.65) {
            const nextSeg = connecting[Math.floor(Math.random() * connecting.length)];
            const otherDx = nextSeg.x2 - nextSeg.x1;
            const otherDz = nextSeg.z2 - nextSeg.z1;
            const otherLenSq = otherDx * otherDx + otherDz * otherDz;
            const newT = THREE.MathUtils.clamp(
              ((currentX - nextSeg.x1) * otherDx + (currentZ - nextSeg.z1) * otherDz) /
                (otherLenSq || 1),
              0.05,
              0.95,
            );
            ped.roadSegId = nextSeg.id;
            ped.t = newT;
            ped.dir = Math.random() > 0.5 ? 1 : -1;
          } else {
            ped.dir = -ped.dir as 1 | -1;
            ped.t = THREE.MathUtils.clamp(ped.t, 0.05, 0.95);
          }
        }
      } else if (ped.state === 'waiting_to_cross') {
        ped.waitTime -= dt;
        ped.speed = 0;
        // Head checks traffic left and right before stepping onto the road
        ped.headLookYaw = Math.sin(ped.waitTime * 4.8) * 0.55;

        const normPerpX = -dirZ * ped.side;
        const normPerpZ = dirX * ped.side;
        const crossDirX = -normPerpX;
        const crossDirZ = -normPerpZ;
        ped.targetYaw = Math.atan2(crossDirX, crossDirZ);

        if (ped.waitTime <= 0) {
          // Check nearby intersection signal + oncoming vehicles so pedestrians wait for red traffic
          const sig = this.world.getTrafficSignal(ped.x, ped.z, crossDirX, crossDirZ);
          const carAhead =
            sig === 'red' ||
            this.trafficAgents.some((a) => Math.hypot(a.x - ped.x, a.z - ped.z) < 11) ||
            (this.inVehicle && distToPlayer < 11);

          if (!carAhead) {
            ped.state = 'crossing';
            ped.crossingProgress = 0;
            ped.speed = ped.baseSpeed * 1.25;
            ped.headLookYaw = 0;
          } else {
            ped.waitTime = 0.8 + Math.random() * 0.5;
          }
        }
      } else if (ped.state === 'crossing') {
        ped.crossingProgress += (ped.speed / (seg.width + 2.5)) * dt;
        const curOffset = THREE.MathUtils.lerp(
          ped.side * laneOffset,
          -ped.side * laneOffset,
          ped.crossingProgress,
        );
        ped.x = seg.x1 + dx * ped.t + -dirZ * curOffset;
        ped.z = seg.z1 + dz * ped.t + dirX * curOffset;
        const normPerpX = -dirZ * ped.side;
        const normPerpZ = dirX * ped.side;
        ped.targetYaw = Math.atan2(-normPerpX, -normPerpZ);

        // If vehicle approaches fast, sprint across!
        if (distToPlayer < 8 && playerSpeed > 2) {
          ped.speed = ped.baseSpeed * 2.1;
        }

        if (ped.crossingProgress >= 1) {
          ped.side = -ped.side as 1 | -1;
          ped.state = 'walking';
          ped.crossingProgress = 0;
          ped.speed = ped.baseSpeed;
          ped.dir = Math.random() > 0.5 ? 1 : -1;
        }
      }

      // Smooth heading rotation
      let diff = ped.targetYaw - ped.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      ped.yaw += diff * Math.min(1.0, dt * 9.0);

      ped.y = groundHeightAt(ped.x, ped.z);
      ped.mesh.position.set(ped.x, ped.y, ped.z);
      ped.mesh.rotation.y = ped.yaw;

      // Skinned GLB AnimationMixer + Animation LOD OR Procedural Rig Fallback
      if (ped.glbApplied && ped.mixer) {
        const cdx = ped.x - camX;
        const cdz = ped.z - camZ;
        const camDistSq = cdx * cdx + cdz * cdz;
        const inFrontOrNear = camDistSq < 484 || cdx * camDirX + cdz * camDirZ > -8;

        if (camDistSq < 8100 && inFrontOrNear) {
          if (ped.state === 'sitting') {
            this.playPedestrianClip(ped, 'sitdown', 0.25, 1.0, true);
          } else if (ped.state === 'fleeing' || ped.speed > ped.baseSpeed * 1.65) {
            const runScale = THREE.MathUtils.clamp(ped.speed / 2.6, 0.85, 1.4);
            this.playPedestrianClip(ped, 'run', 0.14, runScale);
          } else if (ped.speed > 0.1) {
            const walkScale = THREE.MathUtils.clamp(ped.speed / 1.45, 0.55, 1.4);
            this.playPedestrianClip(ped, 'walk', 0.2, walkScale);
          } else if (ped.state !== 'knocked_down') {
            this.playPedestrianClip(ped, 'idle', 0.22, 1.0);
          }
          ped.mixer.update(dt);
        }
      } else {
        if (ped.speed > 0.1) {
          ped.walkCycle += dt * ped.speed * 4.4;
          ped.leftLeg.rotation.x = Math.sin(ped.walkCycle) * 0.46;
          ped.rightLeg.rotation.x = -Math.sin(ped.walkCycle) * 0.46;
          ped.leftShin.rotation.x = Math.max(0, -Math.sin(ped.walkCycle)) * 0.52;
          ped.rightShin.rotation.x = Math.max(0, Math.sin(ped.walkCycle)) * 0.52;
          ped.leftArm.rotation.x = -Math.sin(ped.walkCycle) * 0.38;
          ped.rightArm.rotation.x = Math.sin(ped.walkCycle) * 0.38;
          ped.leftArm.rotation.z = 0;
          ped.rightArm.rotation.z = 0;
          ped.torsoGroup.position.y = 0.82 + Math.abs(Math.sin(ped.walkCycle * 2)) * 0.035;
        } else if (ped.state !== 'startled' && ped.state !== 'knocked_down') {
          ped.leftLeg.rotation.x = 0;
          ped.rightLeg.rotation.x = 0;
          ped.leftShin.rotation.x = 0;
          ped.rightShin.rotation.x = 0;
          ped.leftArm.rotation.x = 0;
          ped.rightArm.rotation.x = 0;
          ped.torsoGroup.position.y = ped.state === 'sitting' ? 0.58 : 0.82;
        }
        ped.head.rotation.y = ped.headLookYaw;
      }
    }
  }

  private updateActiveWaypoint(): void {
    const vState = this.ownedVehicles[this.activeVehicleId];
    const totalCarried = vState.loadedCylinders + (this.carryingOnFoot ? 1 : 0);

    if (this.activeOrder) {
      if (totalCarried >= this.activeOrder.cylindersRequired) {
        if (this.deliveryPhase === 'TO_DEPOT') {
          this.deliveryPhase = 'TO_CUSTOMER';
        }
        const route = this.computeRoute(
          this.playerX,
          this.playerZ,
          this.activeOrder.targetX,
          this.activeOrder.targetZ,
        );
        let trimmed = this.trimRouteForward(route.points, this.playerX, this.playerZ, this.playerYaw);
        if (trimmed.offRouteDist > 26 && route.points.length >= 2) {
          const fresh = this.computeRoute(
            this.playerX,
            this.playerZ,
            this.activeOrder.targetX,
            this.activeOrder.targetZ,
            true,
          );
          trimmed = this.trimRouteForward(fresh.points, this.playerX, this.playerZ, this.playerYaw);
        }
        this.trimmedRoutePoints = trimmed.points;
        this.trimmedRouteLengthMeters = trimmed.lengthMeters;
        this.world.updateGpsRoute(
          this.playerX,
          this.playerZ,
          this.activeOrder.targetX,
          this.activeOrder.targetZ,
          true,
          trimmed.points,
          this.realCityActive,
          this.realCityActive ? (x, z) => this.surfaceY(x, z) : undefined,
        );
      } else {
        if (this.deliveryPhase === 'TO_CUSTOMER') {
          this.deliveryPhase = 'TO_DEPOT';
        }
        // Guide to nearest owned depot (Real Vista Alegre depot, or Matriz / owned branch)
        const baseDepot = this.getActiveDepotMarkerPos();
        let bestX = baseDepot.x;
        let bestZ = baseDepot.z;
        let bestD = Math.hypot(this.playerX - bestX, this.playerZ - bestZ);
        if (!this.realCityActive) {
          this.company.branches.forEach((b) => {
            if (b.owned) {
              const d = Math.hypot(this.playerX - b.x, this.playerZ - b.z);
              if (d < bestD) {
                bestD = d;
                bestX = b.x;
                bestZ = b.z;
              }
            }
          });
        }
        const route = this.computeRoute(this.playerX, this.playerZ, bestX, bestZ);
        let trimmed = this.trimRouteForward(route.points, this.playerX, this.playerZ, this.playerYaw);
        if (trimmed.offRouteDist > 26 && route.points.length >= 2) {
          const fresh = this.computeRoute(this.playerX, this.playerZ, bestX, bestZ, true);
          trimmed = this.trimRouteForward(fresh.points, this.playerX, this.playerZ, this.playerYaw);
        }
        this.trimmedRoutePoints = trimmed.points;
        this.trimmedRouteLengthMeters = trimmed.lengthMeters;
        this.world.updateGpsRoute(
          this.playerX,
          this.playerZ,
          bestX,
          bestZ,
          true,
          trimmed.points,
          this.realCityActive,
          this.realCityActive ? (x, z) => this.surfaceY(x, z) : undefined,
        );
      }
    } else if (this.customWaypoint) {
      const d = Math.hypot(
        this.playerX - this.customWaypoint.x,
        this.playerZ - this.customWaypoint.z,
      );
      if (d < 8) {
        this.customWaypoint = null;
        this.lastRouteKey = '';
        this.lastRoutePoints = [];
        this.trimmedRoutePoints = [];
        this.trimmedRouteLengthMeters = 0;
        this.world.updateGpsRoute(0, 0, 0, 0, false);
      } else {
        const route = this.computeRoute(
          this.playerX,
          this.playerZ,
          this.customWaypoint.x,
          this.customWaypoint.z,
        );
        const trimmed = this.trimRouteForward(route.points, this.playerX, this.playerZ, this.playerYaw);
        this.trimmedRoutePoints = trimmed.points;
        this.trimmedRouteLengthMeters = trimmed.lengthMeters;
        this.world.updateGpsRoute(
          this.playerX,
          this.playerZ,
          this.customWaypoint.x,
          this.customWaypoint.z,
          true,
          trimmed.points,
          this.realCityActive,
          this.realCityActive ? (x, z) => this.surfaceY(x, z) : undefined,
        );
      }
    } else {
      this.lastRouteKey = '';
      this.lastRoutePoints = [];
      this.trimmedRoutePoints = [];
      this.trimmedRouteLengthMeters = 0;
      this.world.updateGpsRoute(0, 0, 0, 0, false);
    }
  }

  private clampCameraToWorld(
    pivotX: number,
    pivotY: number,
    pivotZ: number,
    desired: THREE.Vector3,
  ): void {
    // Ray-march 14 steps from pivot to desired camera position so camera never clips inside buildings or tree canopies
    const realCollision =
      this.realCityActive && this.realCityManager ? this.realCityManager.getCollisionSystem?.() : null;
    const realTrees: [number, number][] =
      this.realCityActive && this.realCityManager?.builtScene?.treePositions
        ? this.realCityManager.builtScene.treePositions
        : [];

    for (let step = 1; step <= 14; step++) {
      const t = step / 14;
      const cx = THREE.MathUtils.lerp(pivotX, desired.x, t);
      const cz = THREE.MathUtils.lerp(pivotZ, desired.z, t);
      const cy = THREE.MathUtils.lerp(pivotY, desired.y, t);

      if (realCollision) {
        if (realCollision.checkCircle?.(cx, cz, 0.65)) {
          const safeT = Math.max(0.18, (step - 1) / 14);
          desired.x = THREE.MathUtils.lerp(pivotX, desired.x, safeT);
          desired.z = THREE.MathUtils.lerp(pivotZ, desired.z, safeT);
          desired.y = THREE.MathUtils.lerp(pivotY, desired.y, safeT);
          break;
        }
      } else {
        let hit = false;
        for (let i = 0; i < this.world.colliders.length; i++) {
          const c = this.world.colliders[i];
          if (
            cx > c.minX - 0.5 &&
            cx < c.maxX + 0.5 &&
            cz > c.minZ - 0.5 &&
            cz < c.maxZ + 0.5
          ) {
            const safeT = Math.max(0.18, (step - 1) / 14);
            desired.x = THREE.MathUtils.lerp(pivotX, desired.x, safeT);
            desired.z = THREE.MathUtils.lerp(pivotZ, desired.z, safeT);
            desired.y = THREE.MathUtils.lerp(pivotY, desired.y, safeT);
            hit = true;
            break;
          }
        }
        if (hit) break;
      }

      // Avoid clipping inside rounded urban tree canopies
      if (realTrees.length > 0 && cy < 4.5) {
        for (let i = 0; i < realTrees.length; i++) {
          const tp = realTrees[i];
          if (Math.hypot(cx - tp[0], cz - tp[1]) < 1.55) {
            desired.y = Math.max(desired.y, 4.75);
            break;
          }
        }
      }
    }

    // Expulsion guarantee: if camera somehow ends inside a polygon after damping/shake, push it cleanly outside
    if (realCollision?.resolvePolygonDisplacement) {
      const expelled = realCollision.resolvePolygonDisplacement(desired.x, desired.z, 0.85);
      if (expelled.collided) {
        desired.x = expelled.x;
        desired.z = expelled.z;
      }
    }

    const groundAtCam = this.surfaceY(desired.x, desired.z);
    if (desired.y < groundAtCam + 0.75) {
      desired.y = groundAtCam + 0.75;
    }
  }

  private updateFollowCamera(dt: number): void {
    if (this.camManualTimer > 0) {
      this.camManualTimer -= dt;
    } else if (this.cameraSettings.autoCenter && this.inVehicle) {
      // Auto-aligns behind vehicle ONLY when autoCenter is enabled in settings
      if (this.speedMs > 2.0) {
        this.camYawOffset = THREE.MathUtils.damp(this.camYawOffset, 0, 2.5, dt);
      } else if (this.speedMs < -2.2) {
        this.camYawOffset = THREE.MathUtils.damp(this.camYawOffset, Math.PI, 2.0, dt);
      }
    }

    const py = this.surfaceY(this.playerX, this.playerZ);
    const spec = VEHICLE_SPECS[this.activeVehicleId];
    const baseHeight = this.inVehicle ? spec.height : 1.5;

    const forwardInput =
      (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') ? 1 : 0) -
      (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown') ? 1 : 0) -
      this.touchJoyY;
    const strafeInput =
      (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight') ? 1 : 0) -
      (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft') ? 1 : 0) +
      this.touchJoyX;
    const isMovingOnFoot =
      !this.inVehicle && Math.hypot(forwardInput, strafeInput) > 0.08;

    const sprintingOnFoot =
      !this.inVehicle &&
      !this.carryingOnFoot &&
      (this.heldKeys.has('ShiftLeft') ||
        this.heldKeys.has('ShiftRight') ||
        this.touchSprinting);

    // Dynamic GTA FOV widening with speed / sprint
    const speedRatio = Math.min(1, Math.abs(this.speedMs) / 28);
    const targetFov =
      this.cameraMode === 'hood' || this.cameraMode === 'first_person'
        ? 68
        : !this.inVehicle
          ? sprintingOnFoot
            ? 63
            : 58
          : 56 + speedRatio * 11;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
    }

    // First-Person Camera Mode (GTA 5 Style FPS View)
    if (this.cameraMode === 'first_person') {
      if (!this.inVehicle) {
        // First Person On Foot: eye level camera with realistic head bobbing
        this.playerChar.head.visible = false;
        const bob = isMovingOnFoot
          ? Math.sin(this.charRunCycle * 2) * 0.038
          : Math.sin(performance.now() * 0.002) * 0.008;
        const eyeX = this.playerX;
        const eyeY = py + 1.60 + bob;
        const eyeZ = this.playerZ;

        const lookAngle = this.cameraOrbitYaw;
        const lookDirX = -Math.sin(lookAngle);
        const lookDirZ = -Math.cos(lookAngle);

        this.camera.position.set(eyeX, eyeY, eyeZ);
        _camTarget.set(
          eyeX + lookDirX * 18,
          eyeY - Math.tan(this.camPitch) * 18,
          eyeZ + lookDirZ * 18,
        );
        this.camera.lookAt(_camTarget);
        return;
      } else {
        // First Person In Vehicle (motorcycle handlebar view or vehicle cabin interior)
        const lookYaw = this.playerYaw + this.camYawOffset;
        let eyeX = this.playerX;
        let eyeY = py + 1.38;
        let eyeZ = this.playerZ;

        if (spec.isMoto) {
          eyeX += Math.sin(this.playerYaw) * 0.28;
          eyeZ += Math.cos(this.playerYaw) * 0.28;
          eyeY = py + 1.34;
        } else {
          // Left-side driver seat inside vehicle cabin (GLBs have Door_L at +X; procedural uses -X)
          const vInst = this.vehicleMeshes[this.activeVehicleId];
          const sideSign = vInst?.glbActive ? 1 : -1;
          eyeX += sideSign * Math.cos(this.playerYaw) * 0.35 + Math.sin(this.playerYaw) * 0.24;
          eyeZ += -sideSign * Math.sin(this.playerYaw) * 0.35 + Math.cos(this.playerYaw) * 0.24;
          eyeY = py + 1.25;
        }

        this.camera.position.set(eyeX, eyeY, eyeZ);
        _camTarget.set(
          eyeX + Math.sin(lookYaw) * 20,
          eyeY - Math.tan(this.camPitch) * 20,
          eyeZ + Math.cos(lookYaw) * 20,
        );
        this.camera.lookAt(_camTarget);
        return;
      }
    } else {
      this.playerChar.head.visible = true;
    }

    if (this.cameraMode === 'hood' && this.inVehicle) {
      const lookYaw = this.playerYaw + this.camYawOffset;
      _camDesired.set(
        this.playerX + Math.sin(this.playerYaw) * 0.45,
        py + baseHeight + 0.35,
        this.playerZ + Math.cos(this.playerYaw) * 0.45,
      );
      _camTarget.set(
        _camDesired.x + Math.sin(lookYaw) * 18,
        _camDesired.y - 0.5,
        _camDesired.z + Math.cos(lookYaw) * 18,
      );
      this.camera.position.lerp(_camDesired, Math.min(1, dt * 18));
      this.camera.lookAt(_camTarget);
      return;
    }

    const zoomMul = this.cameraSettings.distanceZoom * this.camZoom;

    if (!this.inVehicle) {
      // GTA Over-the-Right-Shoulder Character Camera with independent orbit
      if (this.camManualTimer > 0) {
        this.camManualTimer -= dt;
      } else if (this.cameraSettings.autoCenter && isMovingOnFoot && forwardInput > 0.4) {
        let diff = this.playerYaw + Math.PI - this.cameraOrbitYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.cameraOrbitYaw += diff * Math.min(1, dt * 1.5);
      }

      const orbitYaw = this.cameraOrbitYaw;
      const dist = (sprintingOnFoot ? 4.15 : 3.55) * zoomMul;
      const height = 1.48 * zoomMul;

      const desiredX = this.playerX + Math.sin(orbitYaw) * dist;
      const desiredZ = this.playerZ + Math.cos(orbitYaw) * dist;
      const desiredY = py + height + Math.sin(this.camPitch) * dist * 0.45;

      _camDesired.set(desiredX, desiredY, desiredZ);
      this.clampCameraToWorld(this.playerX, py + 1.35, this.playerZ, _camDesired);

      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 12, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 10, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 12, dt);

      const targetY = py + 1.25 - Math.sin(this.camPitch) * 0.35;
      _camTarget.set(this.playerX, targetY, this.playerZ);
      this.camera.lookAt(_camTarget);
      return;
    }

    // GTA Dynamic Vehicle Chase Camera with full 360° orbiting freedom
    let dist = (spec.isMoto ? 5.65 : 6.1 + spec.length * 0.48) * zoomMul;
    let height = (spec.isMoto ? 2.15 : 2.35 + spec.height * 0.45) * zoomMul;

    if (this.cameraMode === 'chase_close') {
      dist = (spec.isMoto ? 3.9 : 4.5 + spec.length * 0.35) * zoomMul;
      height = (spec.isMoto ? 1.68 : 1.88 + spec.height * 0.35) * zoomMul;
    } else if (this.cameraMode === 'top_down') {
      dist = 16.5 * zoomMul;
      height = 22.0 * zoomMul;
    }

    dist += speedRatio * 1.15;

    const orbitYaw = this.playerYaw + Math.PI + this.camYawOffset;
    const cornerSwing =
      this.cameraMode === 'top_down' ? 0 : -this.steerAngle * speedRatio * 0.45;

    const desiredX = this.playerX + Math.sin(orbitYaw) * dist - Math.cos(orbitYaw) * cornerSwing;
    const desiredZ = this.playerZ + Math.cos(orbitYaw) * dist + Math.sin(orbitYaw) * cornerSwing;
    const desiredY = py + height + Math.sin(this.camPitch) * dist * 0.45;

    _camDesired.set(desiredX, desiredY, desiredZ);
    this.clampCameraToWorld(this.playerX, py + baseHeight * 0.8, this.playerZ, _camDesired);

    if (this.snapCameraNextFrame) {
      this.camera.position.copy(_camDesired);
      this.snapCameraNextFrame = false;
    } else {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 10, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 8, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 10, dt);
      // Re-clamp actual damped position so fast cornering never swings the camera into a wall
      this.clampCameraToWorld(this.playerX, py + baseHeight * 0.8, this.playerZ, this.camera.position);
    }

    // Camera impact shake decay
    if (this.cameraShake > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake;
      this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 12, dt);
    }

    // Stable centered lookAt target that moves naturally with vehicle center and pitch
    const targetPitchY = Math.sin(this.camPitch) * 0.4;
    const forwardLead = Math.cos(this.camYawOffset) * 1.2;
    const targetX = this.playerX + Math.sin(this.playerYaw) * forwardLead;
    const targetZ = this.playerZ + Math.cos(this.playerYaw) * forwardLead;
    const targetY = py + baseHeight * 0.72 - targetPitchY;

    _camTarget.set(targetX, targetY, targetZ);
    this.camera.lookAt(_camTarget);
  }

  private triggerNextGasNewsClip(playAudio: boolean): void {
    const district = getDistrictAt(this.playerX, this.playerZ);
    const ctxClip =
      this.radioNewsIndex % 3 === 1
        ? buildContextualGasNewsClip({
            weather: this.weather,
            activeEvent: this.activeEvent,
            districtName: DISTRICT_NAMES[district],
            stockFull: this.company.stockFull,
          })
        : null;

    if (ctxClip) {
      this.activeNewsClip = ctxClip;
    } else {
      this.activeNewsClip =
        GAS_MARKET_NEWS_CLIPS[this.radioNewsIndex % GAS_MARKET_NEWS_CLIPS.length];
    }
    this.radioNewsIndex++;
    this.radioTrackTimer = 0;

    if (playAudio && this.activeNewsClip && this.inVehicle && this.mode === 'PLAYING') {
      this.audio.playNewsBulletin(this.activeNewsClip.headline);
    }
  }

  private updateRadioSimulation(dt: number): void {
    this.audio.setRadioSuspended(this.mode !== 'PLAYING' || !this.inVehicle);
    if (!this.inVehicle || this.radioStationId === 'off') {
      return;
    }

    if (this.radioStationId === 'noticias_gas') {
      this.radioTrackTimer += dt;
      if (!this.activeNewsClip || this.radioTrackTimer >= 12.5) {
        this.triggerNextGasNewsClip(true);
      }
      return;
    }

    // Music station: advance track title periodically + occasional Plantão do Gás news break
    if (this.radioNewsBreakRemaining > 0) {
      this.radioNewsBreakRemaining -= dt;
      if (this.radioNewsBreakRemaining <= 0) {
        this.radioNewsBreakRemaining = 0;
        this.activeNewsClip = null;
        this.audio.setNewsBreakActive(false);
      }
      return;
    }

    this.radioTrackTimer += dt;
    if (this.radioTrackTimer >= 26) {
      this.radioTrackTimer = 0;
      const info = getStationInfo(this.radioStationId);
      this.radioTrackIndex = (this.radioTrackIndex + 1) % info.tracks.length;
    }

    this.radioNewsBreakTimer -= dt;
    if (this.radioNewsBreakTimer <= 0) {
      this.radioNewsBreakTimer = 46 + Math.random() * 18;
      this.radioNewsBreakRemaining = 11;
      this.audio.setNewsBreakActive(true);
      this.triggerNextGasNewsClip(true);
    }
  }

  private buildRadioSnapshot(district: DistrictId): RadioStateSnapshot {
    const info = getStationInfo(this.radioStationId);
    const isNewsBreak =
      this.radioStationId === 'noticias_gas' || this.radioNewsBreakRemaining > 0;
    const nowPlayingTitle =
      isNewsBreak && this.activeNewsClip
        ? `${this.activeNewsClip.tag}: ${this.activeNewsClip.headline}`
        : info.tracks[this.radioTrackIndex % info.tracks.length];

    const signalStrength =
      district === 'morro' || district === 'rodovia' ? 2 : 3;

    return {
      stationId: this.radioStationId,
      frequency: info.frequency,
      stationName: info.name,
      shortName: info.shortName,
      genre: info.genre,
      category: info.category,
      nowPlayingTitle,
      isNewsBreak,
      activeNewsClip: isNewsBreak ? this.activeNewsClip : null,
      signalStrength,
    };
  }

  public getSnapshot(): HudSnapshot {
    const vState = this.ownedVehicles[this.activeVehicleId];
    const spec = VEHICLE_SPECS[this.activeVehicleId];
    const lvInfo = PROGRESSION_LEVELS[this.level - 1] || PROGRESSION_LEVELS[0];
    const nextLv = PROGRESSION_LEVELS[this.level] || null;
    const district = getDistrictAt(this.playerX, this.playerZ);

    let deliveryDistanceMeters = 0;
    if (this.activeOrder) {
      const depotMarker = this.getActiveDepotMarkerPos();
      const tx =
        this.deliveryPhase === 'TO_DEPOT' ? depotMarker.x : this.activeOrder.targetX;
      const tz =
        this.deliveryPhase === 'TO_DEPOT' ? depotMarker.z : this.activeOrder.targetZ;
      if (this.trimmedRoutePoints.length >= 2 && this.trimmedRouteLengthMeters > 0) {
        deliveryDistanceMeters = Math.round(this.trimmedRouteLengthMeters);
      } else if (this.lastRoutePoints.length >= 2 && this.lastRouteLengthMeters > 0) {
        deliveryDistanceMeters = Math.round(this.lastRouteLengthMeters);
      } else {
        deliveryDistanceMeters = Math.round(
          Math.hypot(this.playerX - tx, this.playerZ - tz),
        );
      }
    }

    const eventLabels: Record<RandomEventType, string> = {
      none: '',
      transito_intenso: 'Trânsito Intenso',
      chuva_forte: 'Chuva Forte (+35% Bônus)',
      cliente_impaciente: 'Cliente Impaciente',
      pico_pedidos: 'Alta Demanda de Pedidos',
    };

    // Clone ownedVehicles shallowly so React sees clean state
    const vehiclesCopy = {} as Record<VehicleTypeId, OwnedVehicleState>;
    (Object.keys(this.ownedVehicles) as VehicleTypeId[]).forEach((k) => {
      vehiclesCopy[k] = { ...this.ownedVehicles[k] };
    });

    return {
      mode: this.mode,
      money: Math.round(this.money),
      xp: Math.round(this.xp),
      level: this.level,
      levelTitle: lvInfo.title,
      nextLevelXp: nextLv ? nextLv.minXp : null,
      currentDistrict: district,
      currentDistrictName:
        this.realCityActive && this.realCityManager?.getDistrictAt
          ? this.realCityManager.getDistrictAt(this.playerX, this.playerZ).label
          : DISTRICT_NAMES[district],
      currentStreetName: this.getActiveStreetName(this.playerX, this.playerZ),
      realCityActive: this.realCityActive,
      realCityStatus: this.realCityStatus,
      realCityProgress: this.realCityStatus === 'loading' ? this.realCityProgress : null,
      autopilotActive: this.autopilotActive,
      routeWaypoints:
        this.trimmedRoutePoints.length >= 2
          ? this.trimmedRoutePoints.map(([x, z]) => ({ x, z }))
          : this.lastRoutePoints.length >= 2
            ? this.lastRoutePoints.map(([x, z]) => ({ x, z }))
            : undefined,
      mapRoads: this.realCityActive && this.minimapCache ? this.minimapCache.roads : undefined,
      mapAreas: this.realCityActive && this.minimapCache ? this.minimapCache.areas : undefined,
      mapDepotPos: this.getActiveDepotMarkerPos(),
      mapPois: this.realCityActive && this.minimapCache ? this.minimapCache.pois : undefined,
      debugInfo: this.debugHudEnabled
        ? {
            fps: this.currentFps,
            drawCalls: this.lastSceneDrawCalls || this.renderer.info.render.calls,
            triangles: this.lastSceneTriangles || this.renderer.info.render.triangles,
            buildingsLoaded: this.realCityManager?.cityModel?.buildings?.length ?? this.world.colliders.length,
            buildingsRemoved: this.realCityManager?.cityModel?.removedOverlapsCount ?? 0,
            roadSegments: this.realCityManager?.cityModel?.roads?.length ?? 0,
            treesCount: this.realCityManager?.builtScene?.treePositions?.length ?? 0,
            relocatedProps: this.realCityManager?.builtScene?.relocatedPropsCount ?? 0,
            gameTime: `${String(Math.floor(this.gameTimeMinutes / 60)).padStart(2, '0')}:${String(Math.floor(this.gameTimeMinutes % 60)).padStart(2, '0')}`,
            buildingsNearCorridor: this.realCityManager?.builtScene?.buildingsNearCorridor ?? 0,
            spawnNearestBldgDist: this.realCityManager?.builtScene?.spawnNearestBldgDist ?? 0,
            visibleChunks: this.realCityManager?.builtScene?.visibleChunks ?? 0,
            totalChunks: this.realCityManager?.builtScene?.totalChunks ?? 0,
            elevationMeters: Number(this.surfaceY(this.playerX, this.playerZ).toFixed(1)),
            distRiverMeters: this.realCityManager?.getDistanceToRiver?.(this.playerX, this.playerZ) ?? 999,
            bridgesCount: this.realCityManager?.cityModel?.bridgesCount ?? 0,
            elevationSource: this.realCityManager?.cityModel?.elevationSource ?? 'flat',
            qualityMode: this.getQualityModeLabel(),
            chunkRadiusMeters: this.getRealCityLodParams().chunkRadius,
          }
        : undefined,
      inVehicle: this.inVehicle,
      activeVehicleId: this.activeVehicleId,
      activeVehicleName: spec.name,
      speedKmh: Math.round(Math.abs(this.speedMs) * 3.6),
      fuel: Math.round(vState.fuel),
      health: Math.round(vState.health),
      loadedCylinders: vState.loadedCylinders,
      maxCargoCapacity: this.getMaxCargoCapacity(this.activeVehicleId),
      carryingOnFoot: this.carryingOnFoot,
      gameTimeMinutes: Math.floor(this.gameTimeMinutes),
      dayCount: this.dayCount,
      weather: this.weather,
      activeEvent: this.activeEvent,
      activeEventLabel: eventLabels[this.activeEvent],
      smogFactor: Number(this.currentSmog.toFixed(2)),
      activeOrder: this.activeOrder ? { ...this.activeOrder } : null,
      deliveryPhase: this.deliveryPhase,
      deliveryDistanceMeters,
      activeDeliveryElapsedSec: this.activeOrderStartTime > 0
        ? Math.max(0, parseFloat(((performance.now() / 1000) - this.activeOrderStartTime).toFixed(1)))
        : 0,
      activeRouteRecord: (() => {
        if (!this.activeOrder) return null;
        const propGold = Math.max(35, Math.round(this.activeOrder.distanceMeters / 8 + 30));
        const rec = this.leaderboard.routes[this.getRouteIdForOrder(this.activeOrder)] ?? null;
        if (!rec) {
          return {
            routeId: this.getRouteIdForOrder(this.activeOrder),
            routeName: this.activeOrder.address,
            fromDistrict: this.realCityActive ? 'Vista Alegre' : 'Centro',
            toDistrict: this.activeOrder.districtName,
            targetTimeSec: Math.round(propGold * 1.15),
            goldTimeSec: propGold,
            silverTimeSec: Math.round(propGold * 1.28),
            bronzeTimeSec: Math.round(propGold * 1.6),
            bestTimeSec: null,
            bestSpeedKmh: 0,
            bestEarnings: 0,
            totalRuns: 0,
            medal: null,
          };
        }
        const bestValid = rec.bestTimeSec !== null && rec.bestTimeSec <= 300 ? rec.bestTimeSec : null;
        return {
          ...rec,
          goldTimeSec: this.realCityActive ? propGold : Math.max(rec.goldTimeSec, propGold),
          silverTimeSec: this.realCityActive ? Math.round(propGold * 1.28) : rec.silverTimeSec,
          bronzeTimeSec: this.realCityActive ? Math.round(propGold * 1.6) : rec.bronzeTimeSec,
          bestTimeSec: bestValid,
        };
      })(),
      availableOrders: this.availableOrders,
      interactionPrompt: this.getCurrentInteractionPrompt(),
      customWaypoint: this.customWaypoint,
      cameraMode: this.cameraMode,
      cameraSettings: { ...this.cameraSettings },
      muted: this.audio.muted,
      musicEnabled: this.radioStationId !== 'off',
      radio: this.buildRadioSnapshot(district),
      company: {
        ...this.company,
        employees: this.company.employees.map((e) => ({ ...e })),
        branches: this.company.branches.map((b) => ({ ...b })),
      },
      ownedVehicles: vehiclesCopy,
      parkedVehicles: (Object.keys(VEHICLE_SPECS) as VehicleTypeId[])
        .filter((id) => this.isVehicleOwned(id) && !(this.inVehicle && id === this.activeVehicleId))
        .map((id) => {
          const vs = this.ownedVehicles[id];
          const sp = VEHICLE_SPECS[id];
          return {
            typeId: id,
            x: vs.x,
            z: vs.z,
            yaw: vs.yaw,
            name: sp.name,
            isMoto: sp.isMoto,
            streetName: getStreetNameAt(vs.x, vs.z),
          };
        }),
      playerPos: { x: this.playerX, z: this.playerZ, yaw: this.playerYaw },
      trafficDots: this.realCityActive
        ? []
        : this.trafficAgents
            .filter((ag) => Math.hypot(ag.x - this.playerX, ag.z - this.playerZ) < 190)
            .map((ag) => ({ x: Math.round(ag.x), z: Math.round(ag.z) })),
      lastDeliverySummary: this.lastDeliverySummary,
      leaderboard: {
        ...this.leaderboard,
        routes: { ...this.leaderboard.routes },
        recentRuns: [...this.leaderboard.recentRuns],
      },
      achievementState: this.getAchievementState(),
      graphicsSettings: { ...this.graphicsSettings },
      fpsEstimate: this.currentFps,
      remotePlayerDots: this.isMultiplayerSession
        ? (this.remotePlayersRenderer?.getMinimapDots() ?? [])
        : [],
      multiplayerActive: this.isMultiplayerSession,
      multiplayerMode: this.mpState?.room?.settings.mode,
      multiplayerOrdersMeta: this.isMultiplayerSession && this.mpState?.room
        ? Object.fromEntries(
            Object.entries(this.mpState.room.orders).map(([id, o]) => [
              id,
              {
                status: o.status,
                acceptedById: o.acceptedById,
                acceptedByName: o.acceptedByName,
              },
            ]),
          )
        : undefined,
    };
  }

  private pushHudSnapshot(): void {
    this.callbacks.onHudUpdate(this.getSnapshot());
  }

  public getOwnedVehicleIds(): VehicleTypeId[] {
    return (Object.keys(VEHICLE_SPECS) as VehicleTypeId[]).filter((id) =>
      this.isVehicleOwned(id),
    );
  }

  /**
   * Toggle between original look ("Antes" / Clássico) and the 6-technique
   * cinematic city upgrade ("Depois" / Cinema) live with zero gameplay changes.
   */
  public setCinematicMode(enabled: boolean): void {
    this.cinematicMode = enabled;
    this.world.setCinematicMode(enabled);
    if (!this.isSoftwareGl) {
      this.scene.environment = enabled ? this.cinematicEnvTex : this.classicEnvTex;
    }
    if (this.gradePass) {
      this.gradePass.uniforms.uStrength.value = enabled ? 1.0 : 0.0;
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = enabled && this.getEffectiveGraphics().bloom;
    }
    this.applyGraphicsSettings(false);
    this.renderer.toneMappingExposure = enabled ? 1.06 : 1.08;
  }

  public isCinematicMode(): boolean {
    return this.cinematicMode;
  }

  private detectMobileViewport(): boolean {
    if (typeof window === 'undefined') return false;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    return Math.min(w, h) < 768 || (w < 960 && hasTouch);
  }

  private getEffectiveQualityTier(): Exclude<GraphicsPreset, 'auto'> {
    if (this.isSoftwareGl || this.adaptiveForcedLow) return 'low';
    return this.graphicsSettings.preset === 'auto' ? this.autoTier : this.graphicsSettings.preset;
  }

  private getQualityModeLabel(): 'Alta' | 'Média' | 'Econômica' {
    const tier = this.getEffectiveQualityTier();
    return tier === 'high' ? 'Alta' : tier === 'low' ? 'Econômica' : 'Média';
  }

  private getRealCityLodParams(): {
    chunkRadius: number;
    buildingRadius: number;
    maxBuildings: number;
    treeRadius: number;
    maxTrees: number;
    fogNear: number;
    fogFar: number;
  } {
    const tier = this.getEffectiveQualityTier();
    if (tier === 'low') {
      return {
        chunkRadius: 170,
        buildingRadius: 155,
        maxBuildings: 46,
        treeRadius: 115,
        maxTrees: 85,
        fogNear: 110,
        fogFar: 235,
      };
    }
    if (this.isMobileViewport) {
      return {
        chunkRadius: 170,
        buildingRadius: 165,
        maxBuildings: 56,
        treeRadius: 130,
        maxTrees: 110,
        fogNear: 115,
        fogFar: 250,
      };
    }
    if (tier === 'medium') {
      return {
        chunkRadius: 225,
        buildingRadius: 205,
        maxBuildings: 76,
        treeRadius: 155,
        maxTrees: 155,
        fogNear: 155,
        fogFar: 360,
      };
    }
    return {
      chunkRadius: 280,
      buildingRadius: 245,
      maxBuildings: 108,
      treeRadius: 195,
      maxTrees: 220,
      fogNear: 205,
      fogFar: 520,
    };
  }

  private syncRealCityLodAndFog(px = this.playerX, pz = this.playerZ): void {
    if (!this.realCityActive) return;
    const p = this.getRealCityLodParams();
    if (this.scene.fog && this.scene.fog !== this.fog && 'near' in this.scene.fog && 'far' in this.scene.fog) {
      const linFog = this.scene.fog as THREE.Fog;
      linFog.near = p.fogNear;
      linFog.far = p.fogFar;
    }
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    const fLen = Math.hypot(camDir.x, camDir.z) || 1;
    this.realCityManager?.builtScene?.updateCulling?.(
      px,
      pz,
      p.chunkRadius,
      p.buildingRadius,
      p.treeRadius,
      p.maxTrees,
      p.maxBuildings,
      this.camera.position.x,
      this.camera.position.z,
      camDir.x / fLen,
      camDir.z / fLen,
    );
  }

  private applyTargetPixelRatio(width: number, height: number): void {
    const tier = this.getEffectiveQualityTier();
    const targetDpr = this.isSoftwareGl
      ? 0.7
      : tier === 'low'
        ? Math.min(window.devicePixelRatio || 1, 1.0)
        : tier === 'medium'
          ? Math.min(window.devicePixelRatio || 1, this.isMobileViewport ? 1.0 : 1.25)
          : Math.min(window.devicePixelRatio || 1, this.isMobileViewport ? 1.15 : 1.5);
    this.renderer.setPixelRatio(targetDpr);
    if (this.composer) {
      if ('setPixelRatio' in this.composer && typeof (this.composer as { setPixelRatio?: (r: number) => void }).setPixelRatio === 'function') {
        (this.composer as { setPixelRatio: (r: number) => void }).setPixelRatio(targetDpr);
      }
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(
        Math.max(1, Math.floor(width * 0.5)),
        Math.max(1, Math.floor(height * 0.5)),
      );
    }
  }

  private getEffectiveGraphics(): Omit<GraphicsSettings, 'preset'> {
    if (this.adaptiveForcedLow) {
      return GRAPHICS_PRESET_CONFIGS.low;
    }
    if (this.graphicsSettings.preset === 'auto') {
      return GRAPHICS_PRESET_CONFIGS[this.autoTier];
    }
    return {
      planarReflection: this.graphicsSettings.planarReflection,
      volumetricLight: this.graphicsSettings.volumetricLight,
      bloom: this.graphicsSettings.bloom,
      motionBlur: this.graphicsSettings.motionBlur,
      shadows: this.graphicsSettings.shadows,
      gpuParticles: this.graphicsSettings.gpuParticles,
    };
  }

  public getGraphicsSettings(): GraphicsSettings {
    return { ...this.graphicsSettings };
  }

  public setGraphicsPreset(preset: GraphicsPreset): void {
    this.adaptiveForcedLow = false;
    this.lowPerfStreak = 0;
    this.highPerfStreak = 0;
    if (preset === 'auto') {
      this.graphicsSettings = {
        ...DEFAULT_GRAPHICS_SETTINGS,
        preset: 'auto',
      };
      this.autoTier = this.isSoftwareGl ? 'low' : 'medium';
    } else {
      this.graphicsSettings = {
        preset,
        ...GRAPHICS_PRESET_CONFIGS[preset],
      };
    }
    this.applyGraphicsSettings(true);
    this.syncRealCityLodAndFog();
    this.pushHudSnapshot();
  }

  public updateGraphicsSettings(patch: Partial<GraphicsSettings>): void {
    this.adaptiveForcedLow = false;
    this.lowPerfStreak = 0;
    this.highPerfStreak = 0;
    this.graphicsSettings = {
      ...this.graphicsSettings,
      ...patch,
      // When user manually flips a toggle, keep their explicit choices active instead of auto overriding
      preset: patch.preset ?? (this.graphicsSettings.preset === 'auto' ? 'medium' : this.graphicsSettings.preset),
    };
    this.applyGraphicsSettings(true);
    this.syncRealCityLodAndFog();
    this.pushHudSnapshot();
  }

  private applyGraphicsSettings(save = false): void {
    const eff = this.getEffectiveGraphics();
    const tier = this.getEffectiveQualityTier();
    const isEconomic = tier === 'low';
    const allowHeavy = !this.isSoftwareGl && this.cinematicMode && !isEconomic;

    // Shadows quality & toggle (strictly disabled in Econômica)
    const enableShadows = allowHeavy && eff.shadows;
    this.renderer.shadowMap.enabled = enableShadows;
    this.sunLight.castShadow = enableShadows;

    const targetMapSize =
      tier === 'high' ? 2048 : tier === 'medium' ? 1024 : 512;

    if (enableShadows && this.lastShadowMapSize !== targetMapSize) {
      this.lastShadowMapSize = targetMapSize;
      this.sunLight.shadow.mapSize.width = targetMapSize;
      this.sunLight.shadow.mapSize.height = targetMapSize;
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }

    // DPR 1.0 in Econômica (and <= 1.25 / 1.5 in Média / Alta)
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.applyTargetPixelRatio(width, height);

    // Planar river reflections (disabled in real city mode where procedural river is hidden)
    const reflRes = targetMapSize >= 2048 ? 512 : 256;
    this.world.setPlanarReflection(!this.realCityActive && allowHeavy && eff.planarReflection, reflRes);

    // Volumetric light cones (streetlamps + vehicle headlights)
    this.world.setVolumetricLights(allowHeavy && eff.volumetricLight);

    // GPU Particle system
    this.world.setGpuParticles(eff.gpuParticles);
    if (isEconomic) {
      this.adaptiveQualityScale = Math.min(this.adaptiveQualityScale, 0.45);
      this.world.particles.setQualityScale(this.adaptiveQualityScale);
    }

    // Post-processing passes
    if (isEconomic || !allowHeavy || !eff.bloom) {
      this.bypassPostProcess = true;
    } else if (save) {
      this.bypassPostProcess = false;
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = allowHeavy && eff.bloom;
    }
    if (this.motionBlurPass && !(allowHeavy && eff.motionBlur)) {
      this.motionBlurPass.enabled = false;
      this.motionBlurPass.uniforms.uBlurStrength.value = 0;
    }

    // Cap texture anisotropy per graphics tier for mobile bandwidth savings
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const targetAniso =
      targetMapSize >= 2048 ? Math.min(8, maxAniso) : targetMapSize >= 1024 ? Math.min(4, maxAniso) : 1;
    this.textures.setMaxAnisotropy(targetAniso);

    if (save) {
      this.saveToStorage();
    }
  }

  /**
   * Exposes live renderer telemetry for diagnostics/console inspection without cluttering the HUD.
   */
  public getPerformanceStats(): {
    fps: number;
    drawCalls: number;
    triangles: number;
    geometries: number;
    textures: number;
    qualityScale: number;
  } {
    return {
      fps: this.currentFps,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      qualityScale: Number(this.adaptiveQualityScale.toFixed(2)),
    };
  }

  public bindMultiplayerManager(mp: MultiplayerManager): void {
    this.mpUnsub?.();
    this.mpManager = mp;
    if (!this.remotePlayersRenderer) {
      this.remotePlayersRenderer = new RemotePlayersRenderer(this.scene, this.textures, this.audio);
    }

    this.mpUnsub = mp.subscribe((state) => {
      this.mpState = state;
      const room = state.room;
      const matchActive = Boolean(
        room && (room.status === 'countdown' || room.status === 'playing' || room.status === 'finished'),
      );

      if (matchActive && room) {
        if (!this.isMultiplayerSession || this.activeMpRoomCode !== room.code) {
          this.enterMultiplayerMatch(room, state);
        }

        // Sync remote 3D players & shared orders live
        this.remotePlayersRenderer?.syncRoster(
          room.players,
          state.localPlayerId,
          this.playerX,
          this.playerZ,
        );

        const sharedOrders = Object.values(room.orders)
          .filter((o) => o.status === 'available' || o.status === 'accepted')
          .map((o) => ({ ...o }));
        if (!this.activeOrder) {
          this.availableOrders = sharedOrders;
        } else {
          this.availableOrders = sharedOrders.filter((o) => o.id !== this.activeOrder?.id);
          const mineOnServer = room.orders[this.activeOrder.id];
          if (mineOnServer && mineOnServer.acceptedById && mineOnServer.acceptedById !== state.localPlayerId) {
            this.activeOrder = null;
            this.deliveryPhase = null;
          }
        }
        this.pushHudSnapshot();
      } else if (this.isMultiplayerSession) {
        // Returned to lobby or left multiplayer completely
        this.remotePlayersRenderer?.clearAll();
        if (!room) {
          this.exitMultiplayerToSolo();
        } else {
          // Back to lobby inside room
          this.isMultiplayerSession = false;
          this.activeMpRoomCode = null;
          this.restoreSoloCareerBackup();
          this.mode = 'TITLE_MENU';
          this.audio.setRadioSuspended(true);
          this.pushHudSnapshot();
        }
      }
    });
  }

  private enterMultiplayerMatch(room: RoomSnapshot, state: MultiplayerManagerState): void {
    if (!this.soloBackup) {
      this.soloBackup = {
        money: this.money,
        xp: this.xp,
        level: this.level,
        gameTimeMinutes: this.gameTimeMinutes,
        weather: this.weather,
        inVehicle: this.inVehicle,
        activeVehicleId: this.activeVehicleId,
        playerX: this.playerX,
        playerZ: this.playerZ,
        playerYaw: this.playerYaw,
        ownedVehicles: JSON.parse(JSON.stringify(this.ownedVehicles)) as Record<VehicleTypeId, OwnedVehicleState>,
        ownedIds: this.getOwnedVehicleIds(),
        activeOrder: this.activeOrder ? { ...this.activeOrder } : null,
        deliveryPhase: this.deliveryPhase,
        availableOrders: [...this.availableOrders],
      };
    }

    this.isMultiplayerSession = true;
    this.activeMpRoomCode = room.code;

    const myState = room.players[state.localPlayerId];
    const vehId = myState?.vehicleId ?? state.profile.vehicleId;
    const colHex = myState?.colorHex ?? state.profile.colorHex;
    const spawnX = myState?.x ?? DEPOT_SPAWN_X;
    const spawnZ = myState?.z ?? DEPOT_SPAWN_Z;
    const spawnYaw = myState?.yaw ?? DEPOT_SPAWN_YAW;

    this.money = myState?.earnings ?? 0;
    this.gameTimeMinutes = room.settings.timePresetHour * 60;
    this.weather = room.settings.weather;
    this.activeEvent = 'none';
    this.activeOrder = null;
    this.deliveryPhase = null;
    this.carryingOnFoot = false;
    this.inVehicle = true;
    this.activeVehicleId = vehId;
    this.ownedSet.add(vehId);
    if (!this.ownedVehicles[vehId]) {
      this.ownedVehicles[vehId] = {
        typeId: vehId,
        colorHex: colHex,
        engineLevel: 1,
        cargoLevel: 1,
        fuel: 100,
        health: 100,
        x: spawnX,
        y: groundHeightAt(spawnX, spawnZ),
        z: spawnZ,
        yaw: spawnYaw,
        loadedCylinders: 0,
      };
    } else {
      this.ownedVehicles[vehId].colorHex = colHex;
      this.ownedVehicles[vehId].x = spawnX;
      this.ownedVehicles[vehId].z = spawnZ;
      this.ownedVehicles[vehId].yaw = spawnYaw;
      this.ownedVehicles[vehId].fuel = 100;
      this.ownedVehicles[vehId].health = 100;
      this.ownedVehicles[vehId].loadedCylinders = 0;
    }

    this.playerX = spawnX;
    this.playerZ = spawnZ;
    this.playerYaw = spawnYaw;
    this.speedMs = 0;
    this.snapCameraNextFrame = true;
    this.ensureVehicleMesh(vehId);
    this.syncVehicleVisuals();

    if (room.hostId === state.localPlayerId && Object.keys(room.orders).length === 0) {
      void this.mpManager?.refreshOrders(this.generateOrderPool());
    }

    this.mode = 'PLAYING';
    this.audio.setRadioSuspended(false);
    this.pushHudSnapshot();
  }

  private restoreSoloCareerBackup(): void {
    if (!this.soloBackup) return;
    const b = this.soloBackup;
    this.soloBackup = null;
    this.money = b.money;
    this.xp = b.xp;
    this.level = b.level;
    this.gameTimeMinutes = b.gameTimeMinutes;
    this.weather = b.weather;
    this.inVehicle = b.inVehicle;
    this.activeVehicleId = b.activeVehicleId;
    this.playerX = b.playerX;
    this.playerZ = b.playerZ;
    this.playerYaw = b.playerYaw;
    this.ownedVehicles = b.ownedVehicles;
    this.ownedSet = new Set<VehicleTypeId>(b.ownedIds);
    this.activeOrder = b.activeOrder;
    this.deliveryPhase = b.deliveryPhase;
    this.availableOrders = b.availableOrders;
    this.speedMs = 0;
    this.snapCameraNextFrame = true;
    this.syncVehicleVisuals();
  }

  public exitMultiplayerToSolo(): void {
    this.remotePlayersRenderer?.clearAll();
    this.isMultiplayerSession = false;
    this.activeMpRoomCode = null;
    this.restoreSoloCareerBackup();
    this.mode = 'TITLE_MENU';
    this.audio.setRadioSuspended(true);
    this.pushHudSnapshot();
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    if (this.realCityLoadTimer !== null) {
      window.clearTimeout(this.realCityLoadTimer);
      this.realCityLoadTimer = null;
    }

    this.mpUnsub?.();
    this.mpUnsub = null;
    this.remotePlayersRenderer?.dispose();
    this.remotePlayersRenderer = null;

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
    this.renderer.domElement.removeEventListener('wheel', this.onWheel);

    this.world.dispose();
    this.realCityManager?.dispose?.();
    this.audio.dispose();
    this.textures.dispose();
    this.assetManager.dispose();
    this.composer?.dispose();
    this.cinematicEnvTex?.dispose();
    this.classicEnvTex?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
