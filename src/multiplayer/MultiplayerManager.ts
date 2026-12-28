import { DeliveryOrder, VEHICLE_COLORS } from '../types/game';
import {
  CompleteOrderPayload,
  ConnectionStatus,
  CreateRoomInput,
  EmoteId,
  MultiplayerActionResult,
  MultiplayerAdapter,
  MultiplayerBackendMode,
  PlayerProfile,
  RoomPlayerTransform,
  RoomSettings,
  RoomSnapshot,
  SessionHistoryEntry,
  SharedOrderState,
} from '../types/multiplayer';
import { detectFirebaseConfig, hasSyncFirebaseConfig } from './firebaseConfig';
import { FirebaseAdapter } from './FirebaseAdapter';
import { LocalSimulatedAdapter } from './LocalSimulatedAdapter';
import { buildInviteUrl, isValidRoomCodeFormat, normalizeRoomCode, sanitizePlayerName } from './validation';

const PROFILE_STORAGE_KEY = 'gas_delivery_mp_profile_v1';
const SESSION_STORAGE_KEY = 'gas_delivery_mp_session_v1';
const HISTORY_STORAGE_KEY = 'gas_delivery_mp_history_v1';

interface PersistedSession {
  roomCode: string;
  sessionId: string;
  savedAt: number;
}

function makeSessionId(): string {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (c?.randomUUID) return `p_${c.randomUUID().slice(0, 12)}`;
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface MultiplayerManagerState {
  initialized: boolean;
  backendMode: MultiplayerBackendMode;
  isRealOnline: boolean;
  connectionStatus: ConnectionStatus;
  localPlayerId: string;
  profile: PlayerProfile;
  room: RoomSnapshot | null;
  pendingInviteCode: string | null;
  lastError: string | null;
  lastNotice: string | null;
  history: SessionHistoryEntry[];
  pingMs: number;
}

export class MultiplayerManager {
  private adapter: MultiplayerAdapter;
  private profile: PlayerProfile;
  private room: RoomSnapshot | null = null;
  private status: ConnectionStatus = 'offline';
  private pendingInviteCode: string | null = null;
  private lastError: string | null = null;
  private lastNotice: string | null = null;
  private history: SessionHistoryEntry[] = [];
  private listeners = new Set<(state: MultiplayerManagerState) => void>();
  private adapterUnsub: (() => void) | null = null;
  private initialized = false;
  private lastSendAt = 0;
  private recordedResultIds = new Set<number>();
  private reconnectTimer: number | null = null;

  constructor() {
    this.profile = this.loadProfile();
    this.history = this.loadHistory();
    this.pendingInviteCode = this.readInviteCodeFromUrl();
    this.adapter = new LocalSimulatedAdapter(this.profile.sessionId);
    this.bindAdapter(this.adapter);
    void this.initBackend();
  }

  private async initBackend(): Promise<void> {
    const cfg = await detectFirebaseConfig();
    if (cfg && !this.room) {
      const fbAdapter = new FirebaseAdapter(cfg);
      this.adapterUnsub?.();
      this.adapter.dispose();
      this.adapter = fbAdapter;
      this.bindAdapter(fbAdapter);
    }
    this.initialized = true;
    this.emit();

    // Auto-reconnect if player had an active session within the last 10 minutes
    const saved = this.loadSession();
    if (!this.pendingInviteCode && saved && Date.now() - saved.savedAt < 10 * 60 * 1000) {
      if (isValidRoomCodeFormat(saved.roomCode)) {
        const res = await this.joinRoom(saved.roomCode);
        if (!res.ok) {
          this.clearSession();
        }
      }
    }
  }

  private bindAdapter(adapter: MultiplayerAdapter): void {
    this.adapterUnsub = adapter.subscribe((snap, status, notice) => {
      this.room = snap;
      this.status = status;
      if (notice) {
        this.lastNotice = notice;
      }
      if (snap) {
        this.saveSession(snap.code);
        if (snap.status === 'finished' && snap.results && !this.recordedResultIds.has(snap.results.endedAt)) {
          this.recordedResultIds.add(snap.results.endedAt);
          this.recordSessionHistory(snap);
        }
      }
      this.emit();
    });
  }

  private readInviteCodeFromUrl(): string | null {
    if (typeof window === 'undefined') return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('sala');
      if (!code) return null;
      const norm = normalizeRoomCode(code);
      return isValidRoomCodeFormat(norm) ? norm : null;
    } catch {
      return null;
    }
  }

  private loadProfile(): PlayerProfile {
    try {
      const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
        return {
          sessionId: parsed.sessionId || makeSessionId(),
          name: sanitizePlayerName(parsed.name || 'Entregador'),
          colorHex: typeof parsed.colorHex === 'number' ? parsed.colorHex : VEHICLE_COLORS[2].hex,
          vehicleId: parsed.vehicleId || 'moto_simples',
          avatarId: parsed.avatarId || 'capacete_laranja',
        };
      }
    } catch {
      // ignore
    }
    const fallback: PlayerProfile = {
      sessionId: makeSessionId(),
      name: `Entregador ${Math.floor(10 + Math.random() * 89)}`,
      colorHex: VEHICLE_COLORS[2].hex,
      vehicleId: 'moto_simples',
      avatarId: 'capacete_laranja',
    };
    this.saveProfile(fallback);
    return fallback;
  }

  private saveProfile(profile: PlayerProfile): void {
    try {
      localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // ignore
    }
  }

  private loadSession(): PersistedSession | null {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as PersistedSession;
    } catch {
      return null;
    }
  }

  private saveSession(roomCode: string): void {
    try {
      const data: PersistedSession = {
        roomCode,
        sessionId: this.profile.sessionId,
        savedAt: Date.now(),
      };
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }

  private clearSession(): void {
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  private loadHistory(): SessionHistoryEntry[] {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw) as SessionHistoryEntry[];
      return Array.isArray(arr) ? arr.slice(0, 12) : [];
    } catch {
      return [];
    }
  }

  private recordSessionHistory(snap: RoomSnapshot): void {
    if (!snap.results) return;
    const myId = this.getLocalPlayerId();
    const myRankIdx = snap.results.rankings.findIndex((r) => r.playerId === myId);
    const totalDeliveries =
      snap.settings.mode === 'cooperativo'
        ? snap.results.coopDeliveries
        : snap.results.rankings.reduce((s, r) => s + r.deliveries, 0);
    const totalMoney =
      snap.settings.mode === 'cooperativo'
        ? snap.results.coopPoolMoney
        : snap.results.rankings.reduce((s, r) => s + r.earnings, 0);

    const entry: SessionHistoryEntry = {
      id: `${snap.code}_${snap.results.endedAt}`,
      roomCode: snap.code,
      mode: snap.settings.mode,
      endedAt: snap.results.endedAt,
      winnerName: snap.results.rankings[0]?.name ?? 'Equipe',
      totalDeliveries,
      totalMoney,
      myRank: myRankIdx >= 0 ? myRankIdx + 1 : 1,
      playerCount: snap.results.rankings.length,
    };
    this.history = [entry, ...this.history].slice(0, 12);
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(this.history));
    } catch {
      // ignore
    }
  }

  public getState(): MultiplayerManagerState {
    const myId = this.getLocalPlayerId();
    const me = this.room?.players[myId];
    return {
      initialized: this.initialized,
      backendMode: this.adapter.backendMode,
      isRealOnline: this.adapter.isRealOnline(),
      connectionStatus: this.status,
      localPlayerId: myId,
      profile: { ...this.profile },
      room: this.room,
      pendingInviteCode: this.pendingInviteCode,
      lastError: this.lastError,
      lastNotice: this.lastNotice,
      history: this.history,
      pingMs: me?.pingMs ?? (this.adapter.isRealOnline() ? 45 : 8),
    };
  }

  public getLocalPlayerId(): string {
    return this.adapter.getLocalPlayerId() || this.profile.sessionId;
  }

  public hasFirebaseEnvSync(): boolean {
    return hasSyncFirebaseConfig();
  }

  public subscribe(listener: (state: MultiplayerManagerState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const st = this.getState();
    this.listeners.forEach((fn) => fn(st));
  }

  public clearPendingInviteCode(): void {
    this.pendingInviteCode = null;
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('sala')) {
          url.searchParams.delete('sala');
          window.history.replaceState({}, '', url.toString());
        }
      } catch {
        // ignore
      }
    }
    this.emit();
  }

  public updateProfile(patch: Partial<Omit<PlayerProfile, 'sessionId'>>): void {
    this.profile = {
      ...this.profile,
      ...patch,
      name: patch.name !== undefined ? sanitizePlayerName(patch.name) : this.profile.name,
    };
    this.saveProfile(this.profile);
    if (this.room) {
      void this.adapter.updateProfileInRoom(patch);
    }
    this.emit();
  }

  public async createRoom(settings: RoomSettings): Promise<MultiplayerActionResult<RoomSnapshot>> {
    this.lastError = null;
    const input: CreateRoomInput = {
      profile: { ...this.profile },
      settings,
    };
    const res = await this.adapter.createRoom(input);
    if (!res.ok) {
      this.lastError = res.error ?? 'Erro ao criar sala.';
    } else {
      this.pendingInviteCode = null;
    }
    this.emit();
    return res;
  }

  public async joinRoom(code: string): Promise<MultiplayerActionResult<RoomSnapshot>> {
    this.lastError = null;
    const res = await this.adapter.joinRoom(code, { ...this.profile });
    if (!res.ok) {
      this.lastError = res.error ?? 'Não foi possível entrar na sala.';
    } else {
      this.clearPendingInviteCode();
    }
    this.emit();
    return res;
  }

  public async leaveRoom(): Promise<void> {
    this.lastError = null;
    this.clearSession();
    await this.adapter.leaveRoom();
    this.emit();
  }

  public async updateLobbySettings(patch: Partial<RoomSettings>): Promise<MultiplayerActionResult> {
    const res = await this.adapter.updateLobbySettings(patch);
    if (!res.ok) this.lastError = res.error ?? null;
    this.emit();
    return res;
  }

  public async toggleReady(ready: boolean): Promise<void> {
    await this.adapter.toggleReady(ready);
  }

  public async kickPlayer(targetId: string): Promise<MultiplayerActionResult> {
    return this.adapter.kickPlayer(targetId);
  }

  public async addSimulatedBot(): Promise<MultiplayerActionResult> {
    if (!this.adapter.addSimulatedBot) {
      return { ok: false, error: 'Bots disponíveis apenas no modo local simulado.' };
    }
    return this.adapter.addSimulatedBot();
  }

  public async removeSimulatedBot(botId: string): Promise<MultiplayerActionResult> {
    if (!this.adapter.removeSimulatedBot) {
      return { ok: false, error: 'Indisponível.' };
    }
    return this.adapter.removeSimulatedBot(botId);
  }

  public async startMatch(force = false): Promise<MultiplayerActionResult> {
    const res = await this.adapter.startMatch(force);
    if (!res.ok) this.lastError = res.error ?? null;
    this.emit();
    return res;
  }

  public async endMatchAndReturnToLobby(): Promise<MultiplayerActionResult> {
    return this.adapter.endMatchAndReturnToLobby();
  }

  /**
   * Adaptive network send throttle:
   * - 18 Hz when FPS >= 45 & ping < 100ms
   * - 12 Hz normal
   * - 8 Hz when FPS < 30 or ping > 180ms (protects mobile battery & bandwidth)
   */
  public pushLocalTransform(
    transform: Omit<RoomPlayerTransform, 'seq' | 'updatedAt'>,
    fpsEstimate: number,
  ): void {
    if (!this.room || (this.room.status !== 'playing' && this.room.status !== 'countdown')) {
      return;
    }
    const now = performance.now();
    const myPing = this.room.players[this.getLocalPlayerId()]?.pingMs ?? 50;
    const hz =
      fpsEstimate < 30 || myPing > 180
        ? 8
        : fpsEstimate >= 45 && myPing < 100
          ? 18
          : 12;
    const intervalMs = 1000 / hz;
    if (now - this.lastSendAt < intervalMs) return;
    this.lastSendAt = now;
    this.adapter.sendTransform(transform);
  }

  public async claimOrder(orderId: string): Promise<MultiplayerActionResult<SharedOrderState>> {
    return this.adapter.claimOrder(orderId);
  }

  public async updateOrderPhase(
    orderId: string,
    status: 'collected' | 'available',
  ): Promise<MultiplayerActionResult> {
    return this.adapter.updateOrderPhase(orderId, status);
  }

  public async completeOrder(
    payload: CompleteOrderPayload,
  ): Promise<MultiplayerActionResult<{ payout: number; xp: number }>> {
    return this.adapter.completeOrder(payload);
  }

  public async refreshOrders(seedPool: DeliveryOrder[]): Promise<void> {
    await this.adapter.refreshOrders(seedPool);
  }

  public async sendQuickChat(
    kind: 'quick' | 'text',
    text: string,
    emoteId?: EmoteId,
  ): Promise<MultiplayerActionResult> {
    return this.adapter.sendQuickChat(kind, text, emoteId);
  }

  public sendHorn(): void {
    this.adapter.sendHorn();
  }

  public triggerEmote(emoteId: EmoteId): void {
    this.adapter.triggerEmote(emoteId);
  }

  public getInviteUrl(roomCode?: string): string {
    const code = roomCode ?? this.room?.code ?? '';
    return buildInviteUrl(code);
  }

  public dispose(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.adapterUnsub?.();
    this.adapter.dispose();
    this.listeners.clear();
  }
}
