import {
  DeliveryOrder,
  VEHICLE_COLORS,
  VEHICLE_SPECS,
  VehicleTypeId,
} from '../types/game';
import {
  CompleteOrderPayload,
  ConnectionStatus,
  CreateRoomInput,
  EmoteId,
  MatchResultsSummary,
  MultiplayerActionResult,
  MultiplayerAdapter,
  PlayerProfile,
  QUICK_CHAT_PRESETS,
  QuickChatMessage,
  RoomPlayerState,
  RoomPlayerTransform,
  RoomSettings,
  RoomSnapshot,
  SharedOrderState,
} from '../types/multiplayer';
import {
  DEPOT_SPAWN_X,
  DEPOT_SPAWN_YAW,
  DEPOT_SPAWN_Z,
  ROAD_SEGMENTS,
  groundHeightAt,
} from '../game/WorldLayout';
import {
  ChatAntiSpamLimiter,
  clampTransformPayload,
  generateRoomCode,
  isValidRoomCodeFormat,
  normalizeRoomCode,
  sanitizePlayerName,
  sanitizeShortChatText,
  validateOrderCompletion,
} from './validation';

const ROOM_STORAGE_PREFIX = 'gas_delivery_mp_room_v1_';
const CHANNEL_NAME = 'gas_delivery_mp_v1';

interface BroadcastPacket {
  type: 'room_sync' | 'player_transform' | 'ping_req' | 'ping_res';
  roomCode: string;
  senderId: string;
  snapshot?: RoomSnapshot;
  transform?: RoomPlayerTransform;
  sentAt: number;
}

interface SimulatedBotBrain {
  segIdx: number;
  t: number;
  dir: 1 | -1;
  targetOrderId: string | null;
  phase: 'to_depot' | 'to_customer' | 'patrol';
  nextChatAt: number;
  nextHornAt: number;
}

const BOT_NAMES = ['Bot Thiago', 'Bot Júlia', 'Bot Carlinhos', 'Bot Marina'];
const BOT_VEHICLES: VehicleTypeId[] = ['moto_simples', 'moto_carga', 'picape_util', 'fiorino'];

export class LocalSimulatedAdapter implements MultiplayerAdapter {
  public readonly backendMode = 'local_simulated' as const;

  private localPlayerId = '';
  private status: ConnectionStatus = 'offline';
  private room: RoomSnapshot | null = null;
  private listeners = new Set<
    (snapshot: RoomSnapshot | null, status: ConnectionStatus, notice?: string) => void
  >();
  private channel: BroadcastChannel | null = null;
  private heartbeatTimer: number | null = null;
  private botTimer: number | null = null;
  private seqCounter = 0;
  private chatLimiter = new ChatAntiSpamLimiter();
  private botBrains = new Map<string, SimulatedBotBrain>();
  private disposed = false;

  constructor(sessionId: string) {
    this.localPlayerId = sessionId;
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (ev: MessageEvent<BroadcastPacket>) => {
        this.handleBroadcast(ev.data);
      };
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', this.onStorageEvent);
    }
  }

  public isRealOnline(): boolean {
    return false;
  }

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public getLocalPlayerId(): string {
    return this.localPlayerId;
  }

  public getServerTimeOffsetMs(): number {
    return 0;
  }

  public subscribe(
    listener: (snapshot: RoomSnapshot | null, status: ConnectionStatus, notice?: string) => void,
  ): () => void {
    this.listeners.add(listener);
    listener(this.room ? this.cloneRoom(this.room) : null, this.status);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(notice?: string): void {
    const snap = this.room ? this.cloneRoom(this.room) : null;
    this.listeners.forEach((fn) => fn(snap, this.status, notice));
  }

  private cloneRoom(room: RoomSnapshot): RoomSnapshot {
    return JSON.parse(JSON.stringify(room)) as RoomSnapshot;
  }

  private storageKey(code: string): string {
    return `${ROOM_STORAGE_PREFIX}${code}`;
  }

  private readRoomFromStorage(code: string): RoomSnapshot | null {
    try {
      const raw = localStorage.getItem(this.storageKey(code));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as RoomSnapshot;
      if (!parsed || !parsed.code || !parsed.players) return null;
      // Expire stale local rooms older than 30 minutes with no active players
      const now = Date.now();
      const anyFresh = Object.values(parsed.players).some(
        (p) => !p.isBot && p.connected && now - p.lastSeenAt < 1000 * 60 * 30,
      );
      if (!anyFresh && now - parsed.updatedAt > 1000 * 60 * 10) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private persistAndBroadcastRoom(room: RoomSnapshot, notice?: string): void {
    room.updatedAt = Date.now();
    this.room = room;
    try {
      localStorage.setItem(this.storageKey(room.code), JSON.stringify(room));
    } catch {
      // Ignore storage quota errors
    }
    this.channel?.postMessage({
      type: 'room_sync',
      roomCode: room.code,
      senderId: this.localPlayerId,
      snapshot: room,
      sentAt: Date.now(),
    } satisfies BroadcastPacket);
    this.emit(notice);
  }

  private onStorageEvent = (e: StorageEvent): void => {
    if (!this.room || !e.key || e.key !== this.storageKey(this.room.code) || !e.newValue) {
      return;
    }
    try {
      const incoming = JSON.parse(e.newValue) as RoomSnapshot;
      if (incoming.updatedAt >= this.room.updatedAt) {
        this.room = incoming;
        this.emit();
      }
    } catch {
      // Ignore malformed storage payload
    }
  };

  private handleBroadcast(pkt: BroadcastPacket): void {
    if (this.disposed || !pkt || pkt.senderId === this.localPlayerId) return;
    if (!this.room || pkt.roomCode !== this.room.code) return;

    if (pkt.type === 'room_sync' && pkt.snapshot) {
      const prevPlayerCount = Object.keys(this.room.players).length;
      const nextCount = Object.keys(pkt.snapshot.players).length;
      const notice =
        nextCount > prevPlayerCount
          ? 'Novo entregador entrou na sala.'
          : nextCount < prevPlayerCount
            ? 'Um entregador saiu da sala.'
            : undefined;
      this.room = pkt.snapshot;
      this.emit(notice);
    } else if (pkt.type === 'player_transform' && pkt.transform) {
      const target = this.room.players[pkt.senderId];
      if (target) {
        const checked = clampTransformPayload(pkt.transform, target);
        Object.assign(target, checked.sanitized, {
          lastSeenAt: Date.now(),
          connected: true,
          pingMs: Math.max(4, Math.min(80, Date.now() - pkt.sentAt + 8)),
        });
        this.emit();
      }
    }
  }

  private createInitialPlayerState(profile: PlayerProfile, isHost: boolean, index: number): RoomPlayerState {
    const offsetX = (index % 4) * 3.4 - 5.0;
    const offsetZ = Math.floor(index / 4) * 4.2;
    const x = DEPOT_SPAWN_X + offsetX;
    const z = DEPOT_SPAWN_Z + offsetZ;
    return {
      id: profile.sessionId,
      name: sanitizePlayerName(profile.name),
      avatarId: profile.avatarId,
      colorHex: profile.colorHex,
      vehicleId: profile.vehicleId,
      isHost,
      isBot: false,
      ready: isHost,
      connected: true,
      pingMs: 8,
      joinedAt: Date.now(),
      lastSeenAt: Date.now(),
      x,
      y: groundHeightAt(x, z),
      z,
      yaw: DEPOT_SPAWN_YAW,
      vx: 0,
      vz: 0,
      speedKmh: 0,
      steerAngle: 0,
      inVehicle: true,
      carryingOnFoot: false,
      loadedCylinders: 0,
      hornAt: 0,
      emoteId: null,
      emoteAt: 0,
      seq: 0,
      updatedAt: Date.now(),
      deliveries: 0,
      earnings: 0,
      xp: 0,
      distanceMeters: 0,
    };
  }

  public async createRoom(input: CreateRoomInput): Promise<MultiplayerActionResult<RoomSnapshot>> {
    this.localPlayerId = input.profile.sessionId;
    this.status = 'connecting';
    this.emit();

    let code = generateRoomCode(6);
    for (let i = 0; i < 6; i++) {
      if (!this.readRoomFromStorage(code)) break;
      code = generateRoomCode(6);
    }

    const hostPlayer = this.createInitialPlayerState(input.profile, true, 0);
    const room: RoomSnapshot = {
      code,
      backend: 'local_simulated',
      settings: {
        ...input.settings,
        maxPlayers: Math.max(2, Math.min(8, input.settings.maxPlayers)),
      },
      status: 'lobby',
      hostId: hostPlayer.id,
      countdownEndsAt: null,
      roundEndsAt: null,
      coopPoolMoney: 0,
      coopDeliveries: 0,
      players: { [hostPlayer.id]: hostPlayer },
      orders: {},
      chat: [
        {
          id: `sys_${Date.now()}`,
          senderId: 'system',
          senderName: 'Central',
          senderColorHex: 0xf59e0b,
          kind: 'system',
          text: `Sala ${code} criada em modo local simulado. Convide outra aba ou adicione um bot para testar.`,
          createdAt: Date.now(),
        },
      ],
      results: null,
      updatedAt: Date.now(),
    };

    this.status = 'connected';
    this.startTimers();
    this.persistAndBroadcastRoom(room);
    return { ok: true, data: this.cloneRoom(room) };
  }

  public async joinRoom(
    rawCode: string,
    profile: PlayerProfile,
  ): Promise<MultiplayerActionResult<RoomSnapshot>> {
    this.localPlayerId = profile.sessionId;
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCodeFormat(code)) {
      return {
        ok: false,
        error: 'Código inválido. Use 6 letras/números sem espaços (ex: G7K4PM).',
      };
    }

    this.status = 'connecting';
    this.emit();

    const existing = this.readRoomFromStorage(code);
    if (!existing) {
      this.status = 'offline';
      this.emit();
      return {
        ok: false,
        error: `Sala ${code} não encontrada neste navegador. Em modo local simulado, abra outra aba no mesmo navegador ou configure o Firebase.`,
      };
    }

    const alreadyInRoom = existing.players[profile.sessionId];
    const activeCount = Object.values(existing.players).filter((p) => p.connected).length;
    if (!alreadyInRoom && activeCount >= existing.settings.maxPlayers) {
      this.status = 'offline';
      this.emit();
      return {
        ok: false,
        error: `A sala ${code} já está lotada (${existing.settings.maxPlayers}/${existing.settings.maxPlayers}).`,
      };
    }
    if (!alreadyInRoom && existing.status === 'finished') {
      this.status = 'offline';
      this.emit();
      return {
        ok: false,
        error: 'Esta partida já foi encerrada.',
      };
    }

    const nextPlayer = alreadyInRoom
      ? {
          ...alreadyInRoom,
          name: sanitizePlayerName(profile.name),
          colorHex: profile.colorHex,
          vehicleId: profile.vehicleId,
          avatarId: profile.avatarId,
          connected: true,
          lastSeenAt: Date.now(),
        }
      : this.createInitialPlayerState(profile, false, Object.keys(existing.players).length);

    existing.players[profile.sessionId] = nextPlayer;
    if (!alreadyInRoom) {
      this.pushSystemChat(existing, `${nextPlayer.name} entrou na sala.`);
    } else {
      this.pushSystemChat(existing, `${nextPlayer.name} reconectou na sala.`);
    }

    this.status = 'connected';
    this.startTimers();
    this.persistAndBroadcastRoom(existing);
    return { ok: true, data: this.cloneRoom(existing) };
  }

  public async leaveRoom(): Promise<void> {
    this.stopTimers();
    this.botBrains.clear();
    if (this.room) {
      const code = this.room.code;
      const latest = this.readRoomFromStorage(code) ?? this.room;
      const me = latest.players[this.localPlayerId];
      if (me) {
        delete latest.players[this.localPlayerId];
        this.pushSystemChat(latest, `${me.name} saiu da sala.`);
        this.ensureHostIntegrity(latest);
        const remainingHumans = Object.values(latest.players).filter((p) => !p.isBot);
        if (remainingHumans.length === 0) {
          try {
            localStorage.removeItem(this.storageKey(code));
          } catch {
            // ignore
          }
        } else {
          this.persistAndBroadcastRoom(latest);
        }
      }
    }
    this.room = null;
    this.status = 'offline';
    this.emit();
  }

  public async updateProfileInRoom(
    patch: Partial<Pick<PlayerProfile, 'name' | 'colorHex' | 'vehicleId' | 'avatarId'>>,
  ): Promise<void> {
    if (!this.room) return;
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    const me = latest.players[this.localPlayerId];
    if (!me) return;
    if (patch.name !== undefined) me.name = sanitizePlayerName(patch.name);
    if (patch.colorHex !== undefined) me.colorHex = patch.colorHex;
    if (patch.vehicleId !== undefined) me.vehicleId = patch.vehicleId;
    if (patch.avatarId !== undefined) me.avatarId = patch.avatarId;
    me.lastSeenAt = Date.now();
    this.persistAndBroadcastRoom(latest);
  }

  public async updateLobbySettings(patch: Partial<RoomSettings>): Promise<MultiplayerActionResult> {
    if (!this.room) return { ok: false, error: 'Nenhuma sala ativa.' };
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    if (latest.hostId !== this.localPlayerId) {
      return { ok: false, error: 'Apenas o host pode alterar as configurações da sala.' };
    }
    latest.settings = {
      ...latest.settings,
      ...patch,
      maxPlayers: Math.max(
        2,
        Math.min(8, patch.maxPlayers ?? latest.settings.maxPlayers),
      ),
    };
    if (patch.mode) {
      this.pushSystemChat(
        latest,
        `Modo alterado para ${patch.mode === 'cooperativo' ? 'Cooperativo' : 'Competitivo'}.`,
      );
    }
    this.persistAndBroadcastRoom(latest);
    return { ok: true };
  }

  public async toggleReady(ready: boolean): Promise<void> {
    if (!this.room) return;
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    const me = latest.players[this.localPlayerId];
    if (!me) return;
    me.ready = ready;
    me.lastSeenAt = Date.now();
    this.persistAndBroadcastRoom(latest);
  }

  public async kickPlayer(targetPlayerId: string): Promise<MultiplayerActionResult> {
    if (!this.room) return { ok: false, error: 'Nenhuma sala ativa.' };
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    if (latest.hostId !== this.localPlayerId) {
      return { ok: false, error: 'Apenas o host pode remover jogadores.' };
    }
    if (targetPlayerId === this.localPlayerId) {
      return { ok: false, error: 'Você não pode expulsar a si mesmo.' };
    }
    const target = latest.players[targetPlayerId];
    if (!target) return { ok: false, error: 'Jogador não encontrado.' };
    delete latest.players[targetPlayerId];
    this.botBrains.delete(targetPlayerId);
    this.pushSystemChat(latest, `${target.name} foi removido da sala pelo host.`);
    this.persistAndBroadcastRoom(latest);
    return { ok: true };
  }

  public async addSimulatedBot(): Promise<MultiplayerActionResult> {
    if (!this.room) return { ok: false, error: 'Nenhuma sala ativa.' };
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    if (latest.hostId !== this.localPlayerId) {
      return { ok: false, error: 'Apenas o host pode adicionar bots de teste.' };
    }
    const count = Object.keys(latest.players).length;
    if (count >= latest.settings.maxPlayers) {
      return { ok: false, error: 'A sala já atingiu o limite máximo de jogadores.' };
    }
    const botIndex = Object.values(latest.players).filter((p) => p.isBot).length;
    const botId = `bot_${Date.now().toString(36)}_${botIndex}`;
    const name = BOT_NAMES[botIndex % BOT_NAMES.length];
    const vehicleId = BOT_VEHICLES[botIndex % BOT_VEHICLES.length];
    const color = VEHICLE_COLORS[(botIndex + 1) % VEHICLE_COLORS.length].hex;
    const segIdx = botIndex % ROAD_SEGMENTS.length;
    const seg = ROAD_SEGMENTS[segIdx];
    const bx = DEPOT_SPAWN_X + 3.8 + botIndex * 3.4;
    const bz = DEPOT_SPAWN_Z + 1.8;

    latest.players[botId] = {
      id: botId,
      name,
      avatarId: 'bone_azul',
      colorHex: color,
      vehicleId,
      isHost: false,
      isBot: true,
      ready: true,
      connected: true,
      pingMs: 12,
      joinedAt: Date.now(),
      lastSeenAt: Date.now(),
      x: bx,
      y: groundHeightAt(bx, bz),
      z: bz,
      yaw: Math.atan2(seg.x2 - seg.x1, seg.z2 - seg.z1),
      vx: 0,
      vz: 0,
      speedKmh: 0,
      steerAngle: 0,
      inVehicle: true,
      carryingOnFoot: false,
      loadedCylinders: 1,
      hornAt: 0,
      emoteId: null,
      emoteAt: 0,
      seq: 0,
      updatedAt: Date.now(),
      deliveries: 0,
      earnings: 0,
      xp: 0,
      distanceMeters: 0,
    };

    this.botBrains.set(botId, {
      segIdx,
      t: 0.25,
      dir: 1,
      targetOrderId: null,
      phase: 'patrol',
      nextChatAt: Date.now() + 8000 + botIndex * 3500,
      nextHornAt: Date.now() + 10000 + botIndex * 4000,
    });
    this.pushSystemChat(latest, `${name} (simulado) entrou para testar a corrida.`);
    this.persistAndBroadcastRoom(latest);
    return { ok: true };
  }

  public async removeSimulatedBot(botId: string): Promise<MultiplayerActionResult> {
    return this.kickPlayer(botId);
  }

  public async startMatch(force = false): Promise<MultiplayerActionResult> {
    if (!this.room) return { ok: false, error: 'Nenhuma sala ativa.' };
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    if (latest.hostId !== this.localPlayerId) {
      return { ok: false, error: 'Apenas o host pode iniciar a partida.' };
    }
    const players = Object.values(latest.players);
    if (!force && players.some((p) => !p.isHost && !p.ready)) {
      return {
        ok: false,
        error: 'Ainda há jogadores não prontos. Use "Forçar Início" se desejar começar mesmo assim.',
      };
    }

    latest.status = 'countdown';
    latest.countdownEndsAt = Date.now() + 3600;
    latest.roundEndsAt =
      latest.settings.roundDurationSec > 0
        ? Date.now() + 3600 + latest.settings.roundDurationSec * 1000
        : null;
    latest.results = null;
    latest.coopPoolMoney = 0;
    latest.coopDeliveries = 0;

    // Reset round stats & align grid near depot
    players.forEach((p, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      p.x = DEPOT_SPAWN_X + (col - 1.5) * 3.3;
      p.z = DEPOT_SPAWN_Z + row * 4.5;
      p.y = groundHeightAt(p.x, p.z);
      p.yaw = DEPOT_SPAWN_YAW;
      p.vx = 0;
      p.vz = 0;
      p.speedKmh = 0;
      p.deliveries = 0;
      p.earnings = 0;
      p.xp = 0;
      p.distanceMeters = 0;
    });

    this.pushSystemChat(latest, 'Largada autorizada! Contagem regressiva no Depósito São Jorge.');
    this.persistAndBroadcastRoom(latest);
    return { ok: true };
  }

  public async endMatchAndReturnToLobby(): Promise<MultiplayerActionResult> {
    if (!this.room) return { ok: false, error: 'Nenhuma sala ativa.' };
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    if (latest.hostId !== this.localPlayerId) {
      return { ok: false, error: 'Apenas o host pode retornar a sala ao lobby.' };
    }
    latest.status = 'lobby';
    latest.countdownEndsAt = null;
    latest.roundEndsAt = null;
    latest.results = null;
    Object.values(latest.players).forEach((p) => {
      p.ready = p.isHost || p.isBot;
    });
    this.pushSystemChat(latest, 'Sala retornou para o lobby.');
    this.persistAndBroadcastRoom(latest);
    return { ok: true };
  }

  public sendTransform(transform: Omit<RoomPlayerTransform, 'seq' | 'updatedAt'>): void {
    if (!this.room) return;
    const me = this.room.players[this.localPlayerId];
    if (!me) return;

    this.seqCounter++;
    const now = Date.now();
    const candidate: RoomPlayerTransform = {
      ...transform,
      seq: this.seqCounter,
      updatedAt: now,
    };
    const checked = clampTransformPayload(candidate, me);
    const stepDist = Math.hypot(checked.sanitized.x - me.x, checked.sanitized.z - me.z);
    Object.assign(me, checked.sanitized, { lastSeenAt: now, connected: true });
    if (this.room.status === 'playing' && stepDist < 30) {
      me.distanceMeters += stepDist;
    }

    this.channel?.postMessage({
      type: 'player_transform',
      roomCode: this.room.code,
      senderId: this.localPlayerId,
      transform: checked.sanitized,
      sentAt: now,
    } satisfies BroadcastPacket);
  }

  public async claimOrder(orderId: string): Promise<MultiplayerActionResult<SharedOrderState>> {
    if (!this.room) return { ok: false, error: 'Sala desconectada.' };
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    const ord = latest.orders[orderId];
    const me = latest.players[this.localPlayerId];
    if (!ord || !me) return { ok: false, error: 'Pedido indisponível.' };
    if (ord.status !== 'available') {
      return {
        ok: false,
        error: ord.acceptedByName
          ? `Pedido já aceito por ${ord.acceptedByName}.`
          : 'Pedido não está mais disponível.',
      };
    }

    ord.status = 'accepted';
    ord.acceptedById = me.id;
    ord.acceptedByName = me.name;
    ord.acceptedAt = Date.now();
    ord.version++;

    this.pushSystemChat(latest, `${me.name} assumiu o pedido de ${ord.clientName}.`);
    this.persistAndBroadcastRoom(latest);
    return { ok: true, data: ord };
  }

  public async updateOrderPhase(
    orderId: string,
    status: 'collected' | 'available',
  ): Promise<MultiplayerActionResult> {
    if (!this.room) return { ok: false, error: 'Sala desconectada.' };
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    const ord = latest.orders[orderId];
    if (!ord) return { ok: false, error: 'Pedido não encontrado.' };
    if (ord.acceptedById !== this.localPlayerId && latest.hostId !== this.localPlayerId) {
      return { ok: false, error: 'Sem permissão para alterar este pedido.' };
    }
    if (status === 'available') {
      ord.status = 'available';
      ord.acceptedById = null;
      ord.acceptedByName = null;
      ord.acceptedAt = null;
    } else {
      ord.status = 'collected';
    }
    ord.version++;
    this.persistAndBroadcastRoom(latest);
    return { ok: true };
  }

  public async completeOrder(
    payload: CompleteOrderPayload,
  ): Promise<MultiplayerActionResult<{ payout: number; xp: number }>> {
    if (!this.room) return { ok: false, error: 'Sala desconectada.' };
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    const check = validateOrderCompletion(latest, this.localPlayerId, payload);
    if (!check.ok || !check.order || check.cappedPay === undefined || check.cappedXp === undefined) {
      return { ok: false, error: check.error ?? 'Falha ao validar entrega.' };
    }

    const me = latest.players[this.localPlayerId];
    if (!me) return { ok: false, error: 'Jogador não está na sala.' };

    check.order.status = 'delivered';
    check.order.completedById = me.id;
    check.order.completedByName = me.name;
    check.order.completedAt = Date.now();
    check.order.version++;

    me.deliveries += 1;
    me.earnings += check.cappedPay;
    me.xp += check.cappedXp;

    if (latest.settings.mode === 'cooperativo') {
      latest.coopPoolMoney += check.cappedPay;
      latest.coopDeliveries += 1;
    }

    this.pushSystemChat(
      latest,
      `${me.name} entregou para ${check.order.clientName} (+R$ ${check.cappedPay}).`,
    );
    this.persistAndBroadcastRoom(latest);
    return { ok: true, data: { payout: check.cappedPay, xp: check.cappedXp } };
  }

  public async refreshOrders(seedPool: DeliveryOrder[]): Promise<void> {
    if (!this.room) return;
    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    if (latest.hostId !== this.localPlayerId) return;

    // Keep accepted/collected orders, prune old delivered ones, top up to 6 available
    const activeEntries = Object.entries(latest.orders).filter(
      ([, o]) => o.status === 'available' || o.status === 'accepted' || o.status === 'collected',
    );
    const nextOrders: Record<string, SharedOrderState> = {};
    for (const [id, o] of activeEntries.slice(0, 8)) {
      nextOrders[id] = o;
    }

    for (const cand of seedPool) {
      if (Object.keys(nextOrders).length >= 7) break;
      if (nextOrders[cand.id]) continue;
      nextOrders[cand.id] = {
        ...cand,
        status: 'available',
        acceptedById: null,
        acceptedByName: null,
        acceptedAt: null,
        completedById: null,
        completedByName: null,
        completedAt: null,
        version: 1,
      };
    }

    latest.orders = nextOrders;
    this.persistAndBroadcastRoom(latest);
  }

  public async sendQuickChat(
    kind: 'quick' | 'text',
    rawText: string,
    emoteId?: EmoteId,
  ): Promise<MultiplayerActionResult> {
    if (!this.room) return { ok: false, error: 'Nenhuma sala ativa.' };
    const spam = this.chatLimiter.canSend(kind);
    if (!spam.ok) {
      return { ok: false, error: `Aguarde ${spam.waitSec}s antes de enviar outra mensagem.` };
    }
    const text = kind === 'text' ? sanitizeShortChatText(rawText) : rawText.slice(0, 48);
    if (!text) return { ok: false, error: 'Mensagem vazia.' };

    const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
    const me = latest.players[this.localPlayerId];
    if (!me) return { ok: false, error: 'Jogador não encontrado.' };

    const msg: QuickChatMessage = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderId: me.id,
      senderName: me.name,
      senderColorHex: me.colorHex,
      kind,
      text,
      emoteId,
      createdAt: Date.now(),
    };
    latest.chat = [...latest.chat.slice(-29), msg];
    if (emoteId) {
      me.emoteId = emoteId;
      me.emoteAt = Date.now();
    }
    this.persistAndBroadcastRoom(latest);
    return { ok: true };
  }

  public sendHorn(): void {
    if (!this.room) return;
    const me = this.room.players[this.localPlayerId];
    if (!me) return;
    me.hornAt = Date.now();
    this.sendTransform({
      x: me.x,
      y: me.y,
      z: me.z,
      yaw: me.yaw,
      vx: me.vx,
      vz: me.vz,
      speedKmh: me.speedKmh,
      steerAngle: me.steerAngle,
      inVehicle: me.inVehicle,
      carryingOnFoot: me.carryingOnFoot,
      loadedCylinders: me.loadedCylinders,
      vehicleId: me.vehicleId,
      colorHex: me.colorHex,
      hornAt: me.hornAt,
      emoteId: me.emoteId,
      emoteAt: me.emoteAt,
    });
  }

  public triggerEmote(emoteId: EmoteId): void {
    if (!this.room) return;
    const me = this.room.players[this.localPlayerId];
    if (!me) return;
    me.emoteId = emoteId;
    me.emoteAt = Date.now();
    this.sendTransform({
      x: me.x,
      y: me.y,
      z: me.z,
      yaw: me.yaw,
      vx: me.vx,
      vz: me.vz,
      speedKmh: me.speedKmh,
      steerAngle: me.steerAngle,
      inVehicle: me.inVehicle,
      carryingOnFoot: me.carryingOnFoot,
      loadedCylinders: me.loadedCylinders,
      vehicleId: me.vehicleId,
      colorHex: me.colorHex,
      hornAt: me.hornAt,
      emoteId,
      emoteAt: me.emoteAt,
    });
  }

  private pushSystemChat(room: RoomSnapshot, text: string): void {
    room.chat = [
      ...room.chat.slice(-29),
      {
        id: `sys_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        senderId: 'system',
        senderName: 'Central',
        senderColorHex: 0xf59e0b,
        kind: 'system',
        text,
        createdAt: Date.now(),
      },
    ];
  }

  private ensureHostIntegrity(room: RoomSnapshot): boolean {
    const currentHost = room.players[room.hostId];
    if (currentHost && currentHost.connected && !currentHost.isBot) return false;
    const nextCandidate = Object.values(room.players)
      .filter((p) => !p.isBot && p.connected)
      .sort((a, b) => a.joinedAt - b.joinedAt)[0];
    if (!nextCandidate) return false;
    if (currentHost) currentHost.isHost = false;
    nextCandidate.isHost = true;
    room.hostId = nextCandidate.id;
    this.pushSystemChat(
      room,
      `${nextCandidate.name} assumiu como novo host da sala (migração automática).`,
    );
    return true;
  }

  private buildMatchResults(room: RoomSnapshot, reason: MatchResultsSummary['reason']): MatchResultsSummary {
    const rankings = Object.values(room.players)
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        colorHex: p.colorHex,
        avatarId: p.avatarId,
        deliveries: p.deliveries,
        earnings: p.earnings,
        xp: p.xp,
        distanceMeters: Math.round(p.distanceMeters),
        isBot: p.isBot,
      }))
      .sort((a, b) => b.earnings - a.earnings || b.deliveries - a.deliveries);

    return {
      endedAt: Date.now(),
      mode: room.settings.mode,
      reason,
      coopPoolMoney: room.coopPoolMoney,
      coopDeliveries: room.coopDeliveries,
      rankings,
    };
  }

  private startTimers(): void {
    this.stopTimers();
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.room || this.disposed) return;
      const latest = this.readRoomFromStorage(this.room.code) ?? this.room;
      const now = Date.now();
      let dirty = false;

      const me = latest.players[this.localPlayerId];
      if (me) {
        me.lastSeenAt = now;
        me.connected = true;
      }

      // Prune timed-out remote tabs (> 18s without heartbeat) & release their orders
      for (const p of Object.values(latest.players)) {
        if (p.id === this.localPlayerId || p.isBot) continue;
        if (now - p.lastSeenAt > 18000 && p.connected) {
          p.connected = false;
          this.pushSystemChat(latest, `${p.name} perdeu conexão e saiu do mapa.`);
          Object.values(latest.orders).forEach((ord) => {
            if (ord.acceptedById === p.id && ord.status !== 'delivered') {
              ord.status = 'available';
              ord.acceptedById = null;
              ord.acceptedByName = null;
              ord.acceptedAt = null;
            }
          });
          dirty = true;
        }
      }

      if (this.ensureHostIntegrity(latest)) {
        dirty = true;
      }

      // Transition countdown -> playing & playing -> finished (authoritative on host)
      if (latest.hostId === this.localPlayerId) {
        if (
          latest.status === 'countdown' &&
          latest.countdownEndsAt !== null &&
          now >= latest.countdownEndsAt
        ) {
          latest.status = 'playing';
          latest.countdownEndsAt = null;
          this.pushSystemChat(latest, 'Partida iniciada! Boas entregas!');
          dirty = true;
        } else if (
          latest.status === 'playing' &&
          latest.roundEndsAt !== null &&
          now >= latest.roundEndsAt
        ) {
          latest.status = 'finished';
          latest.results = this.buildMatchResults(latest, 'time_up');
          this.pushSystemChat(latest, 'Tempo esgotado! Confira o placar final da sala.');
          dirty = true;
        }
      }

      if (dirty) {
        this.persistAndBroadcastRoom(latest);
      } else {
        try {
          localStorage.setItem(this.storageKey(latest.code), JSON.stringify(latest));
        } catch {
          // ignore
        }
      }
    }, 1000);

    // Lightweight simulated bot courier loop (runs only on host when bots exist)
    this.botTimer = window.setInterval(() => {
      if (!this.room || this.disposed) return;
      if (this.room.hostId !== this.localPlayerId) return;
      if (this.room.status !== 'playing') return;

      const bots = Object.values(this.room.players).filter((p) => p.isBot);
      if (bots.length === 0) return;

      const now = Date.now();
      const dt = 0.25;
      let shouldSyncRoom = false;

      for (const bot of bots) {
        let brain = this.botBrains.get(bot.id);
        if (!brain) {
          brain = {
            segIdx: Math.floor(Math.random() * ROAD_SEGMENTS.length),
            t: 0.3,
            dir: 1,
            targetOrderId: null,
            phase: 'patrol',
            nextChatAt: now + 9000,
            nextHornAt: now + 11000,
          };
          this.botBrains.set(bot.id, brain);
        }

        const spec = VEHICLE_SPECS[bot.vehicleId] ?? VEHICLE_SPECS.moto_simples;
        const speedMs = Math.min(18, (spec.maxSpeedKmh / 3.6) * 0.56);

        // Occasionally accept an available order if none assigned
        if (!brain.targetOrderId && Math.random() < 0.08) {
          const avail = Object.values(this.room.orders).find((o) => o.status === 'available');
          if (avail) {
            avail.status = 'accepted';
            avail.acceptedById = bot.id;
            avail.acceptedByName = bot.name;
            avail.acceptedAt = now;
            avail.version++;
            brain.targetOrderId = avail.id;
            brain.phase = 'to_customer';
            shouldSyncRoom = true;
          }
        }

        const targetOrd = brain.targetOrderId ? this.room.orders[brain.targetOrderId] : undefined;
        if (targetOrd && targetOrd.acceptedById === bot.id && targetOrd.status !== 'delivered') {
          // Steer smoothly toward customer drop point
          const dx = targetOrd.targetX - bot.x;
          const dz = targetOrd.targetZ - bot.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 14) {
            targetOrd.status = 'delivered';
            targetOrd.completedById = bot.id;
            targetOrd.completedByName = bot.name;
            targetOrd.completedAt = now;
            targetOrd.version++;
            bot.deliveries += 1;
            bot.earnings += targetOrd.reward;
            bot.xp += targetOrd.xpReward;
            if (this.room.settings.mode === 'cooperativo') {
              this.room.coopPoolMoney += targetOrd.reward;
              this.room.coopDeliveries += 1;
            }
            bot.emoteId = 'festa';
            bot.emoteAt = now;
            this.pushSystemChat(
              this.room,
              `${bot.name} concluiu entrega para ${targetOrd.clientName} (+R$ ${targetOrd.reward}).`,
            );
            brain.targetOrderId = null;
            brain.phase = 'patrol';
            shouldSyncRoom = true;
          } else {
            const step = Math.min(dist, speedMs * dt);
            const ux = dx / dist;
            const uz = dz / dist;
            bot.x += ux * step;
            bot.z += uz * step;
            bot.y = groundHeightAt(bot.x, bot.z);
            bot.yaw = Math.atan2(ux, uz);
            bot.vx = ux * speedMs;
            bot.vz = uz * speedMs;
            bot.speedKmh = Math.round(speedMs * 3.6);
            bot.distanceMeters += step;
          }
        } else {
          // Follow road segments smoothly
          brain.targetOrderId = null;
          const seg = ROAD_SEGMENTS[brain.segIdx % ROAD_SEGMENTS.length];
          const sdx = seg.x2 - seg.x1;
          const sdz = seg.z2 - seg.z1;
          const len = Math.max(10, Math.hypot(sdx, sdz));
          brain.t += (brain.dir * speedMs * dt) / len;
          if (brain.t >= 0.96 || brain.t <= 0.04) {
            brain.dir = brain.t >= 0.96 ? -1 : 1;
            brain.t = Math.max(0.05, Math.min(0.95, brain.t));
            // Switch to an intersecting road occasionally
            const nx = seg.x1 + sdx * brain.t;
            const nz = seg.z1 + sdz * brain.t;
            for (let si = 0; si < ROAD_SEGMENTS.length; si++) {
              if (si === brain.segIdx) continue;
              const cand = ROAD_SEGMENTS[si];
              if (Math.hypot(cand.x1 - nx, cand.z1 - nz) < 12) {
                brain.segIdx = si;
                brain.t = 0.08;
                brain.dir = 1;
                break;
              }
            }
          }
          const curSeg = ROAD_SEGMENTS[brain.segIdx % ROAD_SEGMENTS.length];
          const cx = curSeg.x1 + (curSeg.x2 - curSeg.x1) * brain.t;
          const cz = curSeg.z1 + (curSeg.z2 - curSeg.z1) * brain.t;
          const dirX = ((curSeg.x2 - curSeg.x1) / Math.max(1, Math.hypot(curSeg.x2 - curSeg.x1, curSeg.z2 - curSeg.z1))) * brain.dir;
          const dirZ = ((curSeg.z2 - curSeg.z1) / Math.max(1, Math.hypot(curSeg.x2 - curSeg.x1, curSeg.z2 - curSeg.z1))) * brain.dir;
          const laneRightX = -dirZ * 2.2;
          const laneRightZ = dirX * 2.2;
          const nextX = cx + laneRightX;
          const nextZ = cz + laneRightZ;
          bot.distanceMeters += Math.hypot(nextX - bot.x, nextZ - bot.z);
          bot.x = nextX;
          bot.z = nextZ;
          bot.y = groundHeightAt(bot.x, bot.z);
          bot.yaw = Math.atan2(dirX, dirZ);
          bot.vx = dirX * speedMs;
          bot.vz = dirZ * speedMs;
          bot.speedKmh = Math.round(speedMs * 3.6);
        }

        if (now >= brain.nextHornAt) {
          brain.nextHornAt = now + 15000 + Math.random() * 14000;
          bot.hornAt = now;
        }
        if (now >= brain.nextChatAt) {
          brain.nextChatAt = now + 18000 + Math.random() * 18000;
          const preset = QUICK_CHAT_PRESETS[Math.floor(Math.random() * QUICK_CHAT_PRESETS.length)];
          bot.emoteId = preset.emoteId ?? 'bora';
          bot.emoteAt = now;
          this.room.chat = [
            ...this.room.chat.slice(-29),
            {
              id: `botm_${now}_${Math.random().toString(36).slice(2, 5)}`,
              senderId: bot.id,
              senderName: bot.name,
              senderColorHex: bot.colorHex,
              kind: 'quick',
              text: preset.label,
              emoteId: preset.emoteId,
              createdAt: now,
            },
          ];
          shouldSyncRoom = true;
        }
        bot.lastSeenAt = now;
        bot.updatedAt = now;
      }

      if (shouldSyncRoom) {
        this.persistAndBroadcastRoom(this.room);
      } else {
        this.emit();
      }
    }, 250);
  }

  private stopTimers(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.botTimer !== null) {
      window.clearInterval(this.botTimer);
      this.botTimer = null;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.stopTimers();
    this.channel?.close();
    this.channel = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this.onStorageEvent);
    }
    this.listeners.clear();
  }
}
