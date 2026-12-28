import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth, signInAnonymously } from 'firebase/auth';
import {
  Database,
  Unsubscribe,
  get,
  getDatabase,
  onDisconnect,
  onValue,
  ref,
  remove,
  runTransaction,
  serverTimestamp,
  set,
  update,
} from 'firebase/database';
import { Firestore, doc, getFirestore, setDoc } from 'firebase/firestore';
import { DeliveryOrder } from '../types/game';
import {
  CompleteOrderPayload,
  ConnectionStatus,
  CreateRoomInput,
  EmoteId,
  MatchResultsSummary,
  MultiplayerActionResult,
  MultiplayerAdapter,
  PlayerProfile,
  QuickChatMessage,
  RoomPlayerState,
  RoomPlayerTransform,
  RoomSettings,
  RoomSnapshot,
  SharedOrderState,
} from '../types/multiplayer';
import { DEPOT_SPAWN_X, DEPOT_SPAWN_YAW, DEPOT_SPAWN_Z, groundHeightAt } from '../game/WorldLayout';
import { FirebaseWebConfig } from './firebaseConfig';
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

/**
 * Real Online Firebase Adapter:
 * - Anonymous Auth (`auth.currentUser.uid`) enforces owner-only writes via RTDB/Firestore rules.
 * - Firebase Realtime Database handles 10-20 Hz positions, `.info/serverTimeOffset`,
 *   `.info/connected`, `onDisconnect`, atomic room/order transactions, and host migration.
 * - Firestore optionally archives finished match summaries for persistent history.
 */
export class FirebaseAdapter implements MultiplayerAdapter {
  public readonly backendMode = 'firebase' as const;

  private app: FirebaseApp;
  private auth: Auth;
  private db: Database;
  private firestore: Firestore | null = null;
  private uid = '';
  private status: ConnectionStatus = 'offline';
  private room: RoomSnapshot | null = null;
  private currentRoomCode: string | null = null;
  private serverTimeOffsetMs = 0;
  private seqCounter = 0;
  private chatLimiter = new ChatAntiSpamLimiter();
  private lastSubmittedTransform: RoomPlayerTransform | null = null;
  private lastDistancePos: { x: number; z: number } | null = null;
  private pendingDistanceAccum = 0;

  private roomUnsub: Unsubscribe | null = null;
  private connectedUnsub: Unsubscribe | null = null;
  private offsetUnsub: Unsubscribe | null = null;
  private hostMonitorTimer: number | null = null;
  private pingTimer: number | null = null;
  private disposed = false;

  private listeners = new Set<
    (snapshot: RoomSnapshot | null, status: ConnectionStatus, notice?: string) => void
  >();

  constructor(config: FirebaseWebConfig) {
    const existingApp = getApps().find((a) => a.name === 'gas_delivery_mp');
    this.app =
      existingApp ??
      initializeApp(
        {
          apiKey: config.apiKey,
          authDomain: config.authDomain,
          databaseURL: config.databaseURL,
          projectId: config.projectId,
          storageBucket: config.storageBucket,
          messagingSenderId: config.messagingSenderId,
          appId: config.appId,
        },
        'gas_delivery_mp',
      );
    this.auth = getAuth(this.app);
    this.db = getDatabase(this.app);
    try {
      this.firestore = config.firestoreDatabaseId
        ? getFirestore(this.app, config.firestoreDatabaseId)
        : getFirestore(this.app);
    } catch {
      this.firestore = null;
    }

    this.offsetUnsub = onValue(ref(this.db, '.info/serverTimeOffset'), (snap) => {
      const val = snap.val();
      if (typeof val === 'number' && Number.isFinite(val)) {
        this.serverTimeOffsetMs = val;
      }
    });
  }

  public isRealOnline(): boolean {
    return true;
  }

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public getLocalPlayerId(): string {
    return this.uid || this.auth.currentUser?.uid || '';
  }

  public getServerTimeOffsetMs(): number {
    return this.serverTimeOffsetMs;
  }

  public subscribe(
    listener: (snapshot: RoomSnapshot | null, status: ConnectionStatus, notice?: string) => void,
  ): () => void {
    this.listeners.add(listener);
    listener(this.room ? { ...this.room } : null, this.status);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(notice?: string): void {
    const snap = this.room ? ({ ...this.room } as RoomSnapshot) : null;
    this.listeners.forEach((fn) => fn(snap, this.status, notice));
  }

  private async ensureSignedIn(): Promise<string> {
    if (this.auth.currentUser?.uid) {
      this.uid = this.auth.currentUser.uid;
      return this.uid;
    }
    const cred = await signInAnonymously(this.auth);
    this.uid = cred.user.uid;
    return this.uid;
  }

  private makeInitialPlayer(profile: PlayerProfile, uid: string, isHost: boolean, idx: number): RoomPlayerState {
    const x = DEPOT_SPAWN_X + ((idx % 4) - 1.5) * 3.3;
    const z = DEPOT_SPAWN_Z + Math.floor(idx / 4) * 4.2;
    const now = Date.now() + this.serverTimeOffsetMs;
    return {
      id: uid,
      name: sanitizePlayerName(profile.name),
      avatarId: profile.avatarId,
      colorHex: profile.colorHex,
      vehicleId: profile.vehicleId,
      isHost,
      isBot: false,
      ready: isHost,
      connected: true,
      pingMs: 45,
      joinedAt: now,
      lastSeenAt: now,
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
      updatedAt: now,
      deliveries: 0,
      earnings: 0,
      xp: 0,
      distanceMeters: 0,
    };
  }

  public async createRoom(input: CreateRoomInput): Promise<MultiplayerActionResult<RoomSnapshot>> {
    try {
      this.status = 'connecting';
      this.emit();
      const uid = await this.ensureSignedIn();

      let code = generateRoomCode(6);
      for (let attempt = 0; attempt < 5; attempt++) {
        const snap = await get(ref(this.db, `rooms/${code}/code`));
        if (!snap.exists()) break;
        code = generateRoomCode(6);
      }

      const hostPlayer = this.makeInitialPlayer(input.profile, uid, true, 0);
      const now = Date.now() + this.serverTimeOffsetMs;
      const roomData: RoomSnapshot = {
        code,
        backend: 'firebase',
        settings: {
          ...input.settings,
          maxPlayers: Math.max(2, Math.min(8, input.settings.maxPlayers)),
        },
        status: 'lobby',
        hostId: uid,
        countdownEndsAt: null,
        roundEndsAt: null,
        coopPoolMoney: 0,
        coopDeliveries: 0,
        players: { [uid]: hostPlayer },
        orders: {},
        chat: [
          {
            id: `sys_${now}`,
            senderId: 'system',
            senderName: 'Central',
            senderColorHex: 0xf59e0b,
            kind: 'system',
            text: `Sala ${code} aberta online! Compartilhe o código ou link.`,
            createdAt: now,
          },
        ],
        results: null,
        updatedAt: now,
      };

      await set(ref(this.db, `rooms/${code}`), roomData);
      this.attachRoomListeners(code, uid);
      return { ok: true, data: roomData };
    } catch (err) {
      this.status = 'error';
      const msg = err instanceof Error ? err.message : 'Erro ao conectar ao Firebase.';
      this.emit(msg);
      return {
        ok: false,
        error: `Não foi possível criar a sala no Firebase (${msg}). Verifique as regras e a autenticação anônima.`,
      };
    }
  }

  public async joinRoom(
    rawCode: string,
    profile: PlayerProfile,
  ): Promise<MultiplayerActionResult<RoomSnapshot>> {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCodeFormat(code)) {
      return {
        ok: false,
        error: 'Código inválido. Use 6 letras/números sem espaços (ex: G7K4PM).',
      };
    }

    try {
      this.status = 'connecting';
      this.emit();
      const uid = await this.ensureSignedIn();

      const roomRef = ref(this.db, `rooms/${code}`);
      const existingRoom = await get(roomRef);
      if (!existingRoom.exists()) {
        this.status = 'offline';
        this.emit();
        return { ok: false, error: `Sala ${code} não encontrada.` };
      }

      const current = existingRoom.val() as RoomSnapshot;
      const players = current.players ?? {};
      const existing = players[uid];
      const connectedCount = Object.values(players).filter((p) => p.connected).length;
      if (!existing && connectedCount >= (current.settings?.maxPlayers ?? 8)) {
        this.status = 'offline';
        this.emit();
        return { ok: false, error: `A sala ${code} já está cheia.` };
      }
      if (!existing && current.status === 'finished') {
        this.status = 'offline';
        this.emit();
        return { ok: false, error: 'Esta partida já terminou.' };
      }

      const now = Date.now() + this.serverTimeOffsetMs;
      const idx = Object.keys(players).length;
      const player = existing
        ? {
            ...existing,
            name: sanitizePlayerName(profile.name),
            colorHex: profile.colorHex,
            vehicleId: profile.vehicleId,
            avatarId: profile.avatarId,
            connected: true,
            lastSeenAt: now,
          }
        : this.makeInitialPlayer(profile, uid, false, idx);

      const currentChat: QuickChatMessage[] = Array.isArray(current.chat)
        ? current.chat
        : (Object.values(current.chat ?? {}) as QuickChatMessage[]);
      const nextChat: QuickChatMessage[] = [
        ...currentChat.slice(-29),
        {
          id: `sys_${Date.now()}`,
          senderId: 'system',
          senderName: 'Central',
          senderColorHex: 0x38bdf8,
          kind: 'system' as const,
          text: existing ? `${player.name} reconectou.` : `${player.name} entrou na sala.`,
          createdAt: now,
        },
      ];

      await update(roomRef, {
        [`players/${uid}`]: player,
        chat: nextChat,
        updatedAt: now,
      });

      const updatedRoom: RoomSnapshot = {
        ...current,
        backend: 'firebase',
        players: { ...players, [uid]: player },
        orders: current.orders ?? {},
        chat: nextChat,
        updatedAt: now,
      };

      this.attachRoomListeners(code, uid);
      return { ok: true, data: updatedRoom };
    } catch (err) {
      this.status = 'error';
      const msg = err instanceof Error ? err.message : 'Erro de rede.';
      this.emit(msg);
      return { ok: false, error: `Falha ao entrar na sala Firebase: ${msg}` };
    }
  }

  private attachRoomListeners(code: string, uid: string): void {
    this.detachRoomListeners();
    this.currentRoomCode = code;
    this.status = 'connected';
    this.lastDistancePos = null;
    this.pendingDistanceAccum = 0;

    // Register disconnect cleanup on server
    const playerStatusRef = ref(this.db, `rooms/${code}/players/${uid}/connected`);
    onDisconnect(playerStatusRef).set(false).catch(() => {});

    this.connectedUnsub = onValue(ref(this.db, '.info/connected'), (snap) => {
      const isOnline = Boolean(snap.val());
      if (isOnline && this.currentRoomCode) {
        this.status = 'connected';
        update(ref(this.db, `rooms/${this.currentRoomCode}/players/${uid}`), {
          connected: true,
          lastSeenAt: serverTimestamp(),
        }).catch(() => {});
        onDisconnect(playerStatusRef).set(false).catch(() => {});
      } else if (this.currentRoomCode) {
        this.status = 'reconnecting';
      }
      this.emit();
    });

    this.roomUnsub = onValue(
      ref(this.db, `rooms/${code}`),
      (snap) => {
        const val = snap.val() as RoomSnapshot | null;
        if (!val) {
          this.room = null;
          this.status = 'offline';
          this.emit('A sala foi encerrada.');
          return;
        }
        // Normalize arrays/maps from RTDB
        val.players = val.players ?? {};
        val.orders = val.orders ?? {};
        val.chat = Array.isArray(val.chat) ? val.chat : Object.values(val.chat ?? {});
        val.backend = 'firebase';
        this.room = val;
        this.emit();
      },
      (error) => {
        this.status = 'reconnecting';
        this.emit(error.message);
      },
    );

    // Ping measurement & host migration / round-end watcher
    this.pingTimer = window.setInterval(async () => {
      if (!this.currentRoomCode || !this.uid || this.disposed) return;
      const t0 = performance.now();
      try {
        await update(ref(this.db, `rooms/${this.currentRoomCode}/players/${this.uid}`), {
          lastSeenAt: serverTimestamp(),
          connected: true,
        });
        const rtt = Math.max(12, Math.round(performance.now() - t0));
        if (this.room?.players[this.uid]) {
          this.room.players[this.uid].pingMs = rtt;
        }
        update(ref(this.db, `rooms/${this.currentRoomCode}/players/${this.uid}`), {
          pingMs: rtt,
        }).catch(() => {});
      } catch {
        this.status = 'reconnecting';
        this.emit();
      }
    }, 4500);

    this.hostMonitorTimer = window.setInterval(() => {
      if (!this.room || !this.currentRoomCode || this.disposed) return;
      const now = Date.now() + this.serverTimeOffsetMs;
      const currentHost = this.room.players[this.room.hostId];

      // Automatic host migration if current host disconnected or timed out (>15s)
      if (
        !currentHost ||
        !currentHost.connected ||
        now - currentHost.lastSeenAt > 15000
      ) {
        const nextHost = Object.values(this.room.players)
          .filter((p) => p.connected && now - p.lastSeenAt < 15000)
          .sort((a, b) => a.joinedAt - b.joinedAt)[0];
        if (nextHost && nextHost.id === this.uid) {
          this.claimHostAuthority(this.currentRoomCode, nextHost.id, nextHost.name).catch(() => {});
        }
      }

      if (this.room.hostId === this.uid) {
        if (
          this.room.status === 'countdown' &&
          this.room.countdownEndsAt !== null &&
          now >= this.room.countdownEndsAt
        ) {
          update(ref(this.db, `rooms/${this.currentRoomCode}`), {
            status: 'playing',
            countdownEndsAt: null,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        } else if (
          this.room.status === 'playing' &&
          this.room.roundEndsAt !== null &&
          now >= this.room.roundEndsAt
        ) {
          this.finalizeRoundOnHost().catch(() => {});
        }
      }
    }, 1000);
  }

  private async claimHostAuthority(code: string, newHostId: string, newHostName: string): Promise<void> {
    await runTransaction(ref(this.db, `rooms/${code}`), (cur: RoomSnapshot | null) => {
      if (!cur || !cur.players?.[newHostId]) return cur;
      const oldHost = cur.players[cur.hostId];
      if (oldHost && oldHost.connected) return cur;
      if (oldHost) oldHost.isHost = false;
      cur.players[newHostId].isHost = true;
      cur.hostId = newHostId;
      cur.chat = [
        ...(cur.chat ?? []).slice(-29),
        {
          id: `sys_${Date.now()}`,
          senderId: 'system',
          senderName: 'Central',
          senderColorHex: 0xf59e0b,
          kind: 'system',
          text: `${newHostName} assumiu como novo host da sala.`,
          createdAt: Date.now() + this.serverTimeOffsetMs,
        },
      ];
      return cur;
    });
  }

  private async finalizeRoundOnHost(): Promise<void> {
    if (!this.room || !this.currentRoomCode) return;
    const rankings = Object.values(this.room.players)
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        colorHex: p.colorHex,
        avatarId: p.avatarId,
        deliveries: p.deliveries,
        earnings: p.earnings,
        xp: p.xp,
        distanceMeters: Math.round(p.distanceMeters),
        isBot: false,
      }))
      .sort((a, b) => b.earnings - a.earnings || b.deliveries - a.deliveries);

    const results: MatchResultsSummary = {
      endedAt: Date.now() + this.serverTimeOffsetMs,
      mode: this.room.settings.mode,
      reason: 'time_up',
      coopPoolMoney: this.room.coopPoolMoney,
      coopDeliveries: this.room.coopDeliveries,
      rankings,
    };

    await update(ref(this.db, `rooms/${this.currentRoomCode}`), {
      status: 'finished',
      results,
      updatedAt: serverTimestamp(),
    });

    if (this.firestore) {
      setDoc(
        doc(this.firestore, 'mp_matches', `${this.currentRoomCode}_${Date.now()}`),
        {
          roomCode: this.currentRoomCode,
          ...results,
        },
      ).catch(() => {});
    }
  }

  private detachRoomListeners(): void {
    this.roomUnsub?.();
    this.roomUnsub = null;
    this.connectedUnsub?.();
    this.connectedUnsub = null;
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.hostMonitorTimer !== null) {
      window.clearInterval(this.hostMonitorTimer);
      this.hostMonitorTimer = null;
    }
  }

  public async leaveRoom(): Promise<void> {
    const code = this.currentRoomCode;
    const uid = this.uid;
    this.detachRoomListeners();
    this.currentRoomCode = null;
    this.room = null;
    this.status = 'offline';
    this.emit();

    if (code && uid) {
      try {
        await remove(ref(this.db, `rooms/${code}/players/${uid}`));
      } catch {
        // Ignore cleanup errors on offline disconnect
      }
    }
  }

  public async updateProfileInRoom(
    patch: Partial<Pick<PlayerProfile, 'name' | 'colorHex' | 'vehicleId' | 'avatarId'>>,
  ): Promise<void> {
    if (!this.currentRoomCode || !this.uid) return;
    const safe: Record<string, unknown> = {};
    if (patch.name !== undefined) safe.name = sanitizePlayerName(patch.name);
    if (patch.colorHex !== undefined) safe.colorHex = patch.colorHex;
    if (patch.vehicleId !== undefined) safe.vehicleId = patch.vehicleId;
    if (patch.avatarId !== undefined) safe.avatarId = patch.avatarId;
    await update(ref(this.db, `rooms/${this.currentRoomCode}/players/${this.uid}`), safe);
  }

  public async updateLobbySettings(patch: Partial<RoomSettings>): Promise<MultiplayerActionResult> {
    if (!this.room || !this.currentRoomCode) return { ok: false, error: 'Nenhuma sala ativa.' };
    if (this.room.hostId !== this.uid) {
      return { ok: false, error: 'Apenas o host pode alterar as configurações.' };
    }
    await update(ref(this.db, `rooms/${this.currentRoomCode}/settings`), patch);
    return { ok: true };
  }

  public async toggleReady(ready: boolean): Promise<void> {
    if (!this.currentRoomCode || !this.uid) return;
    await update(ref(this.db, `rooms/${this.currentRoomCode}/players/${this.uid}`), {
      ready,
    });
  }

  public async kickPlayer(targetPlayerId: string): Promise<MultiplayerActionResult> {
    if (!this.room || !this.currentRoomCode) return { ok: false, error: 'Sala desconectada.' };
    if (this.room.hostId !== this.uid) {
      return { ok: false, error: 'Apenas o host pode remover jogadores.' };
    }
    if (targetPlayerId === this.uid) return { ok: false, error: 'Inválido.' };
    await remove(ref(this.db, `rooms/${this.currentRoomCode}/players/${targetPlayerId}`));
    return { ok: true };
  }

  public async startMatch(force = false): Promise<MultiplayerActionResult> {
    if (!this.room || !this.currentRoomCode) return { ok: false, error: 'Sala desconectada.' };
    if (this.room.hostId !== this.uid) {
      return { ok: false, error: 'Apenas o host pode iniciar a partida.' };
    }
    const players = Object.values(this.room.players);
    if (!force && players.some((p) => !p.isHost && !p.ready)) {
      return { ok: false, error: 'Aguarde todos ficarem prontos ou clique em Forçar Início.' };
    }
    const now = Date.now() + this.serverTimeOffsetMs;
    const roundEndsAt =
      this.room.settings.roundDurationSec > 0
        ? now + 3600 + this.room.settings.roundDurationSec * 1000
        : null;

    await update(ref(this.db, `rooms/${this.currentRoomCode}`), {
      status: 'countdown',
      countdownEndsAt: now + 3600,
      roundEndsAt,
      results: null,
      coopPoolMoney: 0,
      coopDeliveries: 0,
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  }

  public async endMatchAndReturnToLobby(): Promise<MultiplayerActionResult> {
    if (!this.room || !this.currentRoomCode) return { ok: false, error: 'Sala desconectada.' };
    if (this.room.hostId !== this.uid) {
      return { ok: false, error: 'Apenas o host pode voltar ao lobby.' };
    }
    await update(ref(this.db, `rooms/${this.currentRoomCode}`), {
      status: 'lobby',
      countdownEndsAt: null,
      roundEndsAt: null,
      results: null,
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  }

  public sendTransform(transform: Omit<RoomPlayerTransform, 'seq' | 'updatedAt'>): void {
    if (!this.currentRoomCode || !this.uid || this.status !== 'connected') return;
    this.seqCounter++;
    const now = Date.now() + this.serverTimeOffsetMs;
    const candidate: RoomPlayerTransform = {
      ...transform,
      seq: this.seqCounter,
      updatedAt: now,
    };
    const checked = clampTransformPayload(candidate, this.lastSubmittedTransform);
    this.lastSubmittedTransform = checked.sanitized;

    if (this.room?.status === 'playing' && this.lastDistancePos) {
      const d = Math.hypot(
        checked.sanitized.x - this.lastDistancePos.x,
        checked.sanitized.z - this.lastDistancePos.z,
      );
      if (d < 30) this.pendingDistanceAccum += d;
    }
    this.lastDistancePos = { x: checked.sanitized.x, z: checked.sanitized.z };

    const patch: Record<string, unknown> = {
      ...checked.sanitized,
      lastSeenAt: serverTimestamp(),
    };
    if (this.pendingDistanceAccum >= 5 && this.room?.players[this.uid]) {
      patch.distanceMeters = Math.round(
        (this.room.players[this.uid].distanceMeters ?? 0) + this.pendingDistanceAccum,
      );
      this.pendingDistanceAccum = 0;
    }

    update(ref(this.db, `rooms/${this.currentRoomCode}/players/${this.uid}`), patch).catch(() => {});
  }

  public async claimOrder(orderId: string): Promise<MultiplayerActionResult<SharedOrderState>> {
    if (!this.currentRoomCode || !this.uid || !this.room) {
      return { ok: false, error: 'Não conectado à sala.' };
    }
    const me = this.room.players[this.uid];
    if (!me) return { ok: false, error: 'Jogador não encontrado.' };

    let err = '';
    const tx = await runTransaction(
      ref(this.db, `rooms/${this.currentRoomCode}/orders/${orderId}`),
      (ord: SharedOrderState | null) => {
        if (!ord) {
          err = 'Pedido não existe mais.';
          return;
        }
        if (ord.status !== 'available') {
          err = ord.acceptedByName
            ? `Pedido já aceito por ${ord.acceptedByName}.`
            : 'Pedido indisponível.';
          return;
        }
        ord.status = 'accepted';
        ord.acceptedById = this.uid;
        ord.acceptedByName = me.name;
        ord.acceptedAt = Date.now() + this.serverTimeOffsetMs;
        ord.version = (ord.version ?? 0) + 1;
        return ord;
      },
    );

    if (!tx.committed || err) {
      return { ok: false, error: err || 'Outro entregador pegou antes.' };
    }
    return { ok: true, data: tx.snapshot.val() as SharedOrderState };
  }

  public async updateOrderPhase(
    orderId: string,
    status: 'collected' | 'available',
  ): Promise<MultiplayerActionResult> {
    if (!this.currentRoomCode || !this.uid) return { ok: false, error: 'Desconectado.' };
    const ordRef = ref(this.db, `rooms/${this.currentRoomCode}/orders/${orderId}`);
    if (status === 'available') {
      await update(ordRef, {
        status: 'available',
        acceptedById: null,
        acceptedByName: null,
        acceptedAt: null,
      });
    } else {
      await update(ordRef, { status: 'collected' });
    }
    return { ok: true };
  }

  public async completeOrder(
    payload: CompleteOrderPayload,
  ): Promise<MultiplayerActionResult<{ payout: number; xp: number }>> {
    if (!this.room || !this.currentRoomCode || !this.uid) {
      return { ok: false, error: 'Sala desconectada.' };
    }
    const check = validateOrderCompletion(this.room, this.uid, payload);
    if (!check.ok || check.cappedPay === undefined || check.cappedXp === undefined) {
      return { ok: false, error: check.error };
    }

    let txError = '';
    const tx = await runTransaction(
      ref(this.db, `rooms/${this.currentRoomCode}`),
      (cur: RoomSnapshot | null) => {
        if (!cur || !cur.players?.[this.uid]) return;
        const innerCheck = validateOrderCompletion(cur, this.uid, payload);
        if (!innerCheck.ok || !innerCheck.order) {
          txError = innerCheck.error ?? 'Entrega inválida.';
          return;
        }
        innerCheck.order.status = 'delivered';
        innerCheck.order.completedById = this.uid;
        innerCheck.order.completedByName = cur.players[this.uid].name;
        innerCheck.order.completedAt = Date.now() + this.serverTimeOffsetMs;
        innerCheck.order.version = (innerCheck.order.version ?? 0) + 1;

        const p = cur.players[this.uid];
        p.deliveries = (p.deliveries ?? 0) + 1;
        p.earnings = (p.earnings ?? 0) + (innerCheck.cappedPay ?? 0);
        p.xp = (p.xp ?? 0) + (innerCheck.cappedXp ?? 0);

        if (cur.settings?.mode === 'cooperativo') {
          cur.coopPoolMoney = (cur.coopPoolMoney ?? 0) + (innerCheck.cappedPay ?? 0);
          cur.coopDeliveries = (cur.coopDeliveries ?? 0) + 1;
        }
        return cur;
      },
    );

    if (!tx.committed || txError) {
      return { ok: false, error: txError || 'Falha ao confirmar entrega no servidor.' };
    }
    return { ok: true, data: { payout: check.cappedPay, xp: check.cappedXp } };
  }

  public async refreshOrders(seedPool: DeliveryOrder[]): Promise<void> {
    if (!this.room || !this.currentRoomCode || this.room.hostId !== this.uid) return;
    const nextOrders: Record<string, SharedOrderState> = {};
    Object.entries(this.room.orders)
      .filter(([, o]) => o.status === 'available' || o.status === 'accepted' || o.status === 'collected')
      .slice(0, 8)
      .forEach(([id, o]) => {
        nextOrders[id] = o;
      });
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
    await set(ref(this.db, `rooms/${this.currentRoomCode}/orders`), nextOrders);
  }

  public async sendQuickChat(
    kind: 'quick' | 'text',
    rawText: string,
    emoteId?: EmoteId,
  ): Promise<MultiplayerActionResult> {
    if (!this.room || !this.currentRoomCode || !this.uid) {
      return { ok: false, error: 'Não conectado.' };
    }
    const spam = this.chatLimiter.canSend(kind);
    if (!spam.ok) {
      return { ok: false, error: `Aguarde ${spam.waitSec}s antes de enviar novamente.` };
    }
    const text = kind === 'text' ? sanitizeShortChatText(rawText) : rawText.slice(0, 48);
    if (!text) return { ok: false, error: 'Mensagem vazia.' };
    const me = this.room.players[this.uid];
    if (!me) return { ok: false, error: 'Jogador não encontrado.' };

    const msg: QuickChatMessage = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderId: this.uid,
      senderName: me.name,
      senderColorHex: me.colorHex,
      kind,
      text,
      emoteId,
      createdAt: Date.now() + this.serverTimeOffsetMs,
    };

    await runTransaction(ref(this.db, `rooms/${this.currentRoomCode}`), (cur: RoomSnapshot | null) => {
      if (!cur) return cur;
      cur.chat = [...(cur.chat ?? []).slice(-29), msg];
      if (emoteId && cur.players?.[this.uid]) {
        cur.players[this.uid].emoteId = emoteId;
        cur.players[this.uid].emoteAt = msg.createdAt;
      }
      return cur;
    });
    return { ok: true };
  }

  public sendHorn(): void {
    if (!this.currentRoomCode || !this.uid) return;
    update(ref(this.db, `rooms/${this.currentRoomCode}/players/${this.uid}`), {
      hornAt: Date.now() + this.serverTimeOffsetMs,
    }).catch(() => {});
  }

  public triggerEmote(emoteId: EmoteId): void {
    if (!this.currentRoomCode || !this.uid) return;
    update(ref(this.db, `rooms/${this.currentRoomCode}/players/${this.uid}`), {
      emoteId,
      emoteAt: Date.now() + this.serverTimeOffsetMs,
    }).catch(() => {});
  }

  public dispose(): void {
    this.disposed = true;
    this.detachRoomListeners();
    this.offsetUnsub?.();
    this.offsetUnsub = null;
    this.listeners.clear();
  }
}
