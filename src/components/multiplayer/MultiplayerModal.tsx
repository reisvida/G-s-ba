import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Crown,
  Link2,
  Play,
  Plus,
  Radio,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { VEHICLE_COLORS, VEHICLE_SPECS, VehicleTypeId, WeatherType } from '../../types/game';
import {
  AVATAR_OPTIONS,
  MULTIPLAYER_TIME_PRESETS,
  MULTIPLAYER_VEHICLES,
  MULTIPLAYER_WEATHER_PRESETS,
  RoomGameMode,
  RoomSettings,
} from '../../types/multiplayer';
import { MultiplayerManager, MultiplayerManagerState } from '../../multiplayer/MultiplayerManager';
import { normalizeRoomCode } from '../../multiplayer/validation';
import { AvatarBadge } from './AvatarBadge';

interface MultiplayerModalProps {
  mpState: MultiplayerManagerState;
  mpManager: MultiplayerManager;
  inMatch: boolean;
  onClose: () => void;
  onReturnToSolo?: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  mpState,
  mpManager,
  inMatch,
  onClose,
  onReturnToSolo,
}) => {
  const [entryTab, setEntryTab] = useState<'criar' | 'entrar' | 'historico'>(
    mpState.pendingInviteCode ? 'entrar' : 'criar',
  );
  const [joinCodeInput, setJoinCodeInput] = useState(mpState.pendingInviteCode ?? '');
  const [nameInput, setNameInput] = useState(mpState.profile.name);
  const [mode, setMode] = useState<RoomGameMode>('cooperativo');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [roundDurationSec, setRoundDurationSec] = useState(420);
  const [timePresetHour, setTimePresetHour] = useState(14);
  const [weather, setWeather] = useState<WeatherType>('ensolarado');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'error' | 'ok' } | null>(null);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [showSetupHint, setShowSetupHint] = useState(false);

  useEffect(() => {
    if (mpState.pendingInviteCode) {
      setEntryTab('entrar');
      setJoinCodeInput(mpState.pendingInviteCode);
    }
  }, [mpState.pendingInviteCode]);

  const room = mpState.room;
  const isHost = Boolean(room && room.hostId === mpState.localPlayerId);
  const me = room ? room.players[mpState.localPlayerId] : undefined;
  const playersList = room
    ? Object.values(room.players).sort((a, b) => Number(b.isHost) - Number(a.isHost) || a.joinedAt - b.joinedAt)
    : [];
  const allNonHostReady = playersList.filter((p) => !p.isHost).every((p) => p.ready);

  const handleSaveName = () => {
    mpManager.updateProfile({ name: nameInput });
  };

  const handleCreateRoom = async () => {
    handleSaveName();
    setBusy(true);
    setFeedback(null);
    const settings: RoomSettings = {
      mode,
      maxPlayers,
      roundDurationSec,
      timePresetHour,
      weather,
      citySeed: 2026,
    };
    const res = await mpManager.createRoom(settings);
    setBusy(false);
    if (!res.ok) {
      setFeedback({ text: res.error ?? 'Falha ao criar sala.', tone: 'error' });
    }
  };

  const handleJoinRoom = async () => {
    handleSaveName();
    setBusy(true);
    setFeedback(null);
    const res = await mpManager.joinRoom(joinCodeInput);
    setBusy(false);
    if (!res.ok) {
      setFeedback({ text: res.error ?? 'Falha ao entrar na sala.', tone: 'error' });
    }
  };

  const copyText = async (text: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 2000);
    } catch {
      setFeedback({ text: `Copie manualmente: ${text}`, tone: 'ok' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-3xl max-h-[94vh] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white tracking-wide flex items-center gap-2">
              <Users className="w-5 h-5 text-amber-400 shrink-0" />
              <span className="truncate">Multiplayer · Gás Delivery</span>
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
              {mpState.isRealOnline
                ? 'Conectado via Firebase (Realtime Database + Autenticação Anônima)'
                : 'Modo local simulado — configure o Firebase para jogar online de verdade'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela multiplayer"
            className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Honest Backend Notice Banner */}
        <div
          className={`px-4 py-2 sm:px-6 text-xs border-b flex flex-wrap items-center justify-between gap-2 shrink-0 ${
            mpState.isRealOnline
              ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-950/60 border-amber-500/35 text-amber-100'
          }`}
        >
          <div className="flex items-center gap-2">
            {mpState.isRealOnline ? (
              <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>
              {mpState.isRealOnline
                ? 'Servidor online ativo: amigos em qualquer dispositivo podem entrar pelo código ou link.'
                : 'Modo local simulado — configure o Firebase para jogar online de verdade. Neste modo você pode testar com outra aba do navegador ou com bots.'}
            </span>
          </div>
          {!mpState.isRealOnline && (
            <button
              type="button"
              onClick={() => setShowSetupHint((v) => !v)}
              className="text-[11px] font-bold underline text-amber-300 hover:text-amber-200 cursor-pointer whitespace-nowrap"
            >
              {showSetupHint ? 'Ocultar guia' : 'Como ativar online?'}
            </button>
          )}
        </div>

        {showSetupHint && !mpState.isRealOnline && (
          <div className="px-4 py-3 sm:px-6 bg-slate-950/90 border-b border-slate-800 text-[11px] text-slate-300 space-y-1">
            <p className="font-semibold text-amber-300">Resumo para ativar o Firebase (detalhes em MULTIPLAYER.md):</p>
            <p>1. Crie um projeto no console do Firebase, ative <strong>Authentication (Anônima)</strong> e <strong>Realtime Database</strong>.</p>
            <p>2. Cole as credenciais nas variáveis <code className="text-sky-300">VITE_FIREBASE_*</code> ou em <code className="text-sky-300">public/firebase-applet-config.json</code> e publique as regras de <code className="text-sky-300">database.rules.json</code>.</p>
          </div>
        )}

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Player Profile Strip (Name, Avatar, Color, Vehicle) */}
          <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <AvatarBadge
                  avatarId={mpState.profile.avatarId}
                  colorHex={mpState.profile.colorHex}
                  size={44}
                />
                <div className="flex-1 min-w-0">
                  <label htmlFor="mp-player-name" className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Seu Nome de Entregador
                  </label>
                  <input
                    id="mp-player-name"
                    type="text"
                    maxLength={18}
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    onBlur={handleSaveName}
                    placeholder="Seu apelido"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              {/* Avatar picker */}
              <div>
                <div className="text-[11px] font-semibold text-slate-400 mb-1">Avatar</div>
                <div className="flex items-center gap-1.5">
                  {AVATAR_OPTIONS.map((av) => (
                    <button
                      key={av.id}
                      type="button"
                      onClick={() => mpManager.updateProfile({ avatarId: av.id })}
                      title={av.label}
                      className={`p-0.5 rounded-lg border transition-colors cursor-pointer ${
                        mpState.profile.avatarId === av.id
                          ? 'border-amber-400 bg-amber-500/20'
                          : 'border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      <AvatarBadge avatarId={av.id} colorHex={mpState.profile.colorHex} size={30} />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Color & Vehicle selection */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-slate-800/80">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-semibold text-slate-400">Cor:</span>
                {VEHICLE_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={c.name}
                    title={c.name}
                    onClick={() => mpManager.updateProfile({ colorHex: c.hex })}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                      mpState.profile.colorHex === c.hex
                        ? 'border-white scale-110'
                        : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: c.css }}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="mp-vehicle-select" className="text-[11px] font-semibold text-slate-400 whitespace-nowrap">
                  Veículo:
                </label>
                <select
                  id="mp-vehicle-select"
                  value={mpState.profile.vehicleId}
                  onChange={(e) =>
                    mpManager.updateProfile({ vehicleId: e.target.value as VehicleTypeId })
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-400"
                >
                  {MULTIPLAYER_VEHICLES.map((vId) => (
                    <option key={vId} value={vId}>
                      {VEHICLE_SPECS[vId].name} ({VEHICLE_SPECS[vId].cargoCapacity} bot.)
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {feedback && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                feedback.tone === 'error'
                  ? 'bg-red-950/70 border-red-500/45 text-red-200'
                  : 'bg-emerald-950/70 border-emerald-500/45 text-emerald-200'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* View 1: Create / Join / History (No Room Active) */}
          {!room && (
            <div className="space-y-4">
              <div className="flex items-center gap-1 p-1 bg-slate-950 rounded-lg border border-slate-800 w-fit">
                {[
                  { id: 'criar' as const, label: 'Criar Sala' },
                  { id: 'entrar' as const, label: 'Entrar por Código' },
                  { id: 'historico' as const, label: `Histórico (${mpState.history.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setEntryTab(t.id);
                      setFeedback(null);
                    }}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      entryTab === t.id
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {entryTab === 'criar' && (
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setMode('cooperativo')}
                      className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        mode === 'cooperativo'
                          ? 'bg-emerald-950/50 border-emerald-400 text-white'
                          : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div className="font-bold text-sm text-emerald-300">Modo Cooperativo</div>
                      <div className="text-xs text-slate-300 mt-1">
                        Pedidos compartilhados, caixa comum da distribuidora e trabalho em equipe.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMode('competitivo')}
                      className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        mode === 'competitivo'
                          ? 'bg-amber-950/50 border-amber-400 text-white'
                          : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div className="font-bold text-sm text-amber-300">Modo Competitivo</div>
                      <div className="text-xs text-slate-300 mt-1">
                        Cada entregador por si disputando os mesmos pedidos pelo ranking da sala.
                      </div>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="block text-slate-400 mb-1">Máx. Jogadores</label>
                      <select
                        value={maxPlayers}
                        onChange={(e) => setMaxPlayers(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
                      >
                        {[2, 4, 6, 8].map((n) => (
                          <option key={n} value={n}>{n} jogadores</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Duração</label>
                      <select
                        value={roundDurationSec}
                        onChange={(e) => setRoundDurationSec(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
                      >
                        <option value={240}>4 minutos</option>
                        <option value={420}>7 minutos</option>
                        <option value={600}>10 minutos</option>
                        <option value={0}>Sem limite</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Horário</label>
                      <select
                        value={timePresetHour}
                        onChange={(e) => setTimePresetHour(Number(e.target.value))}
                        className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
                      >
                        {MULTIPLAYER_TIME_PRESETS.map((t) => (
                          <option key={t.hour} value={t.hour}>{t.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Clima</label>
                      <select
                        value={weather}
                        onChange={(e) => setWeather(e.target.value as WeatherType)}
                        className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
                      >
                        {MULTIPLAYER_WEATHER_PRESETS.map((w) => (
                          <option key={w.id} value={w.id}>{w.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreateRoom}
                    className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{busy ? 'Criando sala...' : 'Criar Sala'}</span>
                  </button>
                </div>
              )}

              {entryTab === 'entrar' && (
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4 space-y-3">
                  <label htmlFor="mp-room-code" className="block text-xs font-semibold text-slate-300">
                    Digite o código de 6 caracteres da sala (sem zeros ou letras ambíguas):
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      id="mp-room-code"
                      type="text"
                      maxLength={6}
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(normalizeRoomCode(e.target.value))}
                      placeholder="Ex: G7K4PM"
                      className="flex-1 px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono-tabular text-lg font-bold tracking-[0.25em] uppercase focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      disabled={busy || joinCodeInput.length < 6}
                      onClick={handleJoinRoom}
                      className="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{busy ? 'Entrando...' : 'Entrar na Sala'}</span>
                    </button>
                  </div>
                </div>
              )}

              {entryTab === 'historico' && (
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-4">
                  {mpState.history.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">
                      Nenhuma partida multiplayer concluída ainda nesta sessão.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {mpState.history.map((h) => (
                        <div
                          key={h.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-900/90 border border-slate-800 text-xs"
                        >
                          <div>
                            <div className="font-bold text-white">
                              Sala {h.roomCode} · {h.mode === 'cooperativo' ? 'Cooperativo' : 'Competitivo'}
                            </div>
                            <div className="text-slate-400">
                              Vencedor/Destaque: {h.winnerName} · #{h.myRank} de {h.playerCount}
                            </div>
                          </div>
                          <div className="text-right font-mono-tabular">
                            <div className="font-bold text-emerald-400">R$ {h.totalMoney.toLocaleString('pt-BR')}</div>
                            <div className="text-slate-400">{h.totalDeliveries} entregas</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* View 2: Active Room Lobby */}
          {room && (
            <div className="space-y-4">
              {/* Room Code & Invite Controls */}
              <div className="rounded-xl bg-slate-950/80 border border-amber-500/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-semibold text-amber-400">
                    Código da Sala · {room.settings.mode === 'cooperativo' ? 'Cooperativo' : 'Competitivo'} · {playersList.length}/{room.settings.maxPlayers} jogadores
                  </div>
                  <div className="font-mono-tabular text-2xl sm:text-3xl font-black tracking-[0.22em] text-white mt-0.5">
                    {room.code}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(room.code, 'code')}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedType === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedType === 'code' ? 'Copiado' : 'Copiar Código'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => copyText(mpManager.getInviteUrl(room.code), 'link')}
                    className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedType === 'link' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                    <span>{copiedType === 'link' ? 'Link Copiado!' : 'Copiar Link'}</span>
                  </button>
                </div>
              </div>

              {/* Host Settings Switcher */}
              {isHost && room.status === 'lobby' && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 font-semibold">Modo da sala:</span>
                    <button
                      type="button"
                      onClick={() => mpManager.updateLobbySettings({ mode: 'cooperativo' })}
                      className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                        room.settings.mode === 'cooperativo'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      Cooperativo
                    </button>
                    <button
                      type="button"
                      onClick={() => mpManager.updateLobbySettings({ mode: 'competitivo' })}
                      className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                        room.settings.mode === 'competitivo'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      Competitivo
                    </button>
                  </div>

                  {!mpState.isRealOnline && (
                    <button
                      type="button"
                      onClick={() => mpManager.addSimulatedBot()}
                      disabled={playersList.length >= room.settings.maxPlayers}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-45 text-sky-300 font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <span>+ Bot Simulado</span>
                    </button>
                  )}
                </div>
              )}

              {/* Player Roster */}
              <div className="space-y-2">
                {playersList.map((p) => {
                  const spec = VEHICLE_SPECS[p.vehicleId];
                  const isSelf = p.id === mpState.localPlayerId;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border ${
                        isSelf
                          ? 'bg-slate-800/80 border-amber-400/50'
                          : 'bg-slate-950/65 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarBadge avatarId={p.avatarId} colorHex={p.colorHex} size={38} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-sm font-bold text-white truncate">
                            <span className="truncate">{p.name}</span>
                            {p.isHost && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                            {p.isBot && <Bot className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                            {isSelf && <span className="text-[11px] text-amber-300 font-semibold">(Você)</span>}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {spec?.name ?? p.vehicleId} ·{' '}
                            <span className="font-mono-tabular">
                              {p.connected ? `${p.pingMs} ms` : 'Reconectando...'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold ${
                            !p.connected
                              ? 'text-red-400'
                              : p.ready || p.isHost
                                ? 'text-emerald-400'
                                : 'text-slate-400'
                          }`}
                        >
                          {!p.connected ? (
                            <span className="inline-flex items-center gap-1"><WifiOff className="w-3.5 h-3.5" /> Offline</span>
                          ) : p.isHost ? (
                            'Host'
                          ) : p.ready ? (
                            'Pronto'
                          ) : (
                            'Aguardando'
                          )}
                        </span>

                        {isHost && !isSelf && (
                          <button
                            type="button"
                            onClick={() => mpManager.kickPlayer(p.id)}
                            title="Expulsar jogador"
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-red-950 text-slate-400 hover:text-red-300 border border-slate-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Lobby Actions Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={async () => {
                    await mpManager.leaveRoom();
                    onReturnToSolo?.();
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
                >
                  {inMatch ? 'Sair para Single Player' : 'Sair da Sala'}
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {room.status === 'lobby' && !isHost && (
                    <button
                      type="button"
                      onClick={() => mpManager.toggleReady(!(me?.ready ?? false))}
                      className={`px-5 py-2.5 rounded-xl font-extrabold text-xs sm:text-sm cursor-pointer ${
                        me?.ready
                          ? 'bg-slate-800 border border-emerald-400 text-emerald-300'
                          : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      }`}
                    >
                      {me?.ready ? 'Pronto! (Cancelar)' : 'Marcar Pronto'}
                    </button>
                  )}

                  {room.status === 'lobby' && isHost && (
                    <>
                      {!allNonHostReady && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await mpManager.startMatch(true);
                            if (!res.ok) setFeedback({ text: res.error ?? 'Erro', tone: 'error' });
                          }}
                          className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 font-bold text-xs cursor-pointer"
                        >
                          Forçar Início
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!allNonHostReady}
                        onClick={async () => {
                          const res = await mpManager.startMatch(false);
                          if (!res.ok) setFeedback({ text: res.error ?? 'Erro', tone: 'error' });
                        }}
                        className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm flex items-center gap-2 cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-slate-950" />
                        <span>Iniciar Partida</span>
                      </button>
                    </>
                  )}

                  {inMatch && (
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer"
                    >
                      <Radio className="w-4 h-4" />
                      <span>Voltar ao Jogo</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
