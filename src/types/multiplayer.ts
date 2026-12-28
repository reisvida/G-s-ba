import {
  DeliveryOrder,
  DistrictId,
  VehicleTypeId,
  WeatherType,
} from './game';

export type MultiplayerBackendMode = 'firebase' | 'local_simulated';

export type ConnectionStatus =
  | 'offline'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type RoomGameMode = 'cooperativo' | 'competitivo';

export type RoomStatus = 'lobby' | 'countdown' | 'playing' | 'finished';

export type AvatarId = 'capacete_laranja' | 'bone_azul' | 'jaqueta_verde' | 'oculos_pro';

export type EmoteId = 'bora' | 'ok' | 'botijao' | 'turbo' | 'ajuda' | 'festa';

export type OrderSyncStatus = 'available' | 'accepted' | 'collected' | 'delivered' | 'expired';

export interface PlayerProfile {
  sessionId: string;
  name: string;
  colorHex: number;
  vehicleId: VehicleTypeId;
  avatarId: AvatarId;
}

export interface RoomSettings {
  mode: RoomGameMode;
  maxPlayers: number; // 2..8
  roundDurationSec: number; // 0 = livre, 240, 420, 600
  timePresetHour: number; // 8, 12, 17, 21
  weather: WeatherType;
  citySeed: number;
}

export interface RoomPlayerTransform {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speedKmh: number;
  steerAngle: number;
  inVehicle: boolean;
  carryingOnFoot: boolean;
  loadedCylinders: number;
  vehicleId: VehicleTypeId;
  colorHex: number;
  hornAt: number;
  emoteId: EmoteId | null;
  emoteAt: number;
  seq: number;
  updatedAt: number;
}

export interface RoomPlayerState extends RoomPlayerTransform {
  id: string;
  name: string;
  avatarId: AvatarId;
  isHost: boolean;
  isBot: boolean;
  ready: boolean;
  connected: boolean;
  pingMs: number;
  joinedAt: number;
  lastSeenAt: number;
  deliveries: number;
  earnings: number;
  xp: number;
  distanceMeters: number;
}

export interface SharedOrderState extends DeliveryOrder {
  status: OrderSyncStatus;
  acceptedById: string | null;
  acceptedByName: string | null;
  acceptedAt: number | null;
  completedById: string | null;
  completedByName: string | null;
  completedAt: number | null;
  version: number;
}

export interface QuickChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColorHex: number;
  kind: 'quick' | 'text' | 'system' | 'emote';
  text: string;
  emoteId?: EmoteId;
  createdAt: number;
}

export interface SessionHistoryEntry {
  id: string;
  roomCode: string;
  mode: RoomGameMode;
  endedAt: number;
  winnerName: string;
  totalDeliveries: number;
  totalMoney: number;
  myRank: number;
  playerCount: number;
}

export interface MatchResultsSummary {
  endedAt: number;
  mode: RoomGameMode;
  reason: 'time_up' | 'host_ended' | 'goal_reached';
  coopPoolMoney: number;
  coopDeliveries: number;
  rankings: {
    playerId: string;
    name: string;
    colorHex: number;
    avatarId: AvatarId;
    deliveries: number;
    earnings: number;
    xp: number;
    distanceMeters: number;
    isBot: boolean;
  }[];
}

export interface RoomSnapshot {
  code: string;
  backend: MultiplayerBackendMode;
  settings: RoomSettings;
  status: RoomStatus;
  hostId: string;
  countdownEndsAt: number | null;
  roundEndsAt: number | null;
  coopPoolMoney: number;
  coopDeliveries: number;
  players: Record<string, RoomPlayerState>;
  orders: Record<string, SharedOrderState>;
  chat: QuickChatMessage[];
  results: MatchResultsSummary | null;
  updatedAt: number;
}

export interface CompleteOrderPayload {
  orderId: string;
  playerX: number;
  playerZ: number;
  tip: number;
  stars: number;
  elapsedSec: number;
  distanceMeters: number;
}

export interface CreateRoomInput {
  profile: PlayerProfile;
  settings: RoomSettings;
}

export interface MultiplayerActionResult<T = void> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface MultiplayerAdapter {
  readonly backendMode: MultiplayerBackendMode;
  isRealOnline(): boolean;
  getStatus(): ConnectionStatus;
  getLocalPlayerId(): string;
  getServerTimeOffsetMs(): number;
  createRoom(input: CreateRoomInput): Promise<MultiplayerActionResult<RoomSnapshot>>;
  joinRoom(code: string, profile: PlayerProfile): Promise<MultiplayerActionResult<RoomSnapshot>>;
  leaveRoom(): Promise<void>;
  updateProfileInRoom(patch: Partial<Pick<PlayerProfile, 'name' | 'colorHex' | 'vehicleId' | 'avatarId'>>): Promise<void>;
  updateLobbySettings(patch: Partial<RoomSettings>): Promise<MultiplayerActionResult>;
  toggleReady(ready: boolean): Promise<void>;
  kickPlayer(targetPlayerId: string): Promise<MultiplayerActionResult>;
  addSimulatedBot?(): Promise<MultiplayerActionResult>;
  removeSimulatedBot?(botId: string): Promise<MultiplayerActionResult>;
  startMatch(force?: boolean): Promise<MultiplayerActionResult>;
  endMatchAndReturnToLobby(): Promise<MultiplayerActionResult>;
  sendTransform(transform: Omit<RoomPlayerTransform, 'seq' | 'updatedAt'>): void;
  claimOrder(orderId: string): Promise<MultiplayerActionResult<SharedOrderState>>;
  updateOrderPhase(orderId: string, status: 'collected' | 'available'): Promise<MultiplayerActionResult>;
  completeOrder(payload: CompleteOrderPayload): Promise<MultiplayerActionResult<{ payout: number; xp: number }>>;
  refreshOrders(seedPool: DeliveryOrder[]): Promise<void>;
  sendQuickChat(kind: 'quick' | 'text', text: string, emoteId?: EmoteId): Promise<MultiplayerActionResult>;
  sendHorn(): void;
  triggerEmote(emoteId: EmoteId): void;
  subscribe(listener: (snapshot: RoomSnapshot | null, status: ConnectionStatus, notice?: string) => void): () => void;
  dispose(): void;
}

export interface AvatarOption {
  id: AvatarId;
  label: string;
  accentCss: string;
  bgCss: string;
}

export const AVATAR_OPTIONS: AvatarOption[] = [
  { id: 'capacete_laranja', label: 'Capacete Pro', accentCss: '#f97316', bgCss: '#1e3a8a' },
  { id: 'bone_azul', label: 'Boné Express', accentCss: '#38bdf8', bgCss: '#0f172a' },
  { id: 'jaqueta_verde', label: 'Equipe Chama', accentCss: '#22c55e', bgCss: '#064e3b' },
  { id: 'oculos_pro', label: 'Piloto Ouro', accentCss: '#eab308', bgCss: '#3b0764' },
];

export interface QuickChatPreset {
  id: string;
  label: string;
  emoteId?: EmoteId;
}

export const QUICK_CHAT_PRESETS: QuickChatPreset[] = [
  { id: 'bora', label: 'Bora!', emoteId: 'bora' },
  { id: 'preciso_botijao', label: 'Preciso de botijão!', emoteId: 'botijao' },
  { id: 'chegando', label: 'Estou chegando!', emoteId: 'turbo' },
  { id: 'boa', label: 'Boa!', emoteId: 'ok' },
  { id: 'deposito', label: 'Nos vemos no depósito', emoteId: 'ajuda' },
  { id: 'entregue', label: 'Entrega garantida!', emoteId: 'festa' },
];

export const EMOTE_LABELS: Record<EmoteId, { symbol: string; title: string }> = {
  bora: { symbol: '🔥', title: 'Bora!' },
  ok: { symbol: '👍', title: 'Boa!' },
  botijao: { symbol: '🔵', title: 'Botijão P13' },
  turbo: { symbol: '⚡', title: 'Chegando!' },
  ajuda: { symbol: '🤝', title: 'Ajuda' },
  festa: { symbol: '🏆', title: 'Entregue!' },
};

export const MULTIPLAYER_TIME_PRESETS: { label: string; hour: number }[] = [
  { label: 'Manhã (08h)', hour: 8 },
  { label: 'Meio-dia (12h)', hour: 12 },
  { label: 'Entardecer (17h)', hour: 17 },
  { label: 'Noite (21h)', hour: 21 },
];

export const MULTIPLAYER_WEATHER_PRESETS: { id: WeatherType; label: string }[] = [
  { id: 'ensolarado', label: 'Ensolarado' },
  { id: 'nublado', label: 'Nublado' },
  { id: 'chuva', label: 'Chuva' },
];

export const MULTIPLAYER_VEHICLES: VehicleTypeId[] = [
  'moto_simples',
  'moto_carga',
  'picape_util',
  'pickup_riacho',
  'van_cafune',
  'fiorino',
  'kombi',
];

export const DISTRICT_PORTUGUESE_ORDER: DistrictId[] = [
  'vila_nova',
  'centro',
  'morro',
  'rodovia',
  'industrial',
  'jardim',
];
