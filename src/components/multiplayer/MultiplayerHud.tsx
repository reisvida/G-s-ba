import React, { useEffect, useState } from 'react';
import {
  Award,
  Crown,
  LogOut,
  Megaphone,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { MultiplayerManager, MultiplayerManagerState } from '../../multiplayer/MultiplayerManager';
import {
  EMOTE_LABELS,
  EmoteId,
  QUICK_CHAT_PRESETS,
} from '../../types/multiplayer';
import { AvatarBadge } from './AvatarBadge';

interface MultiplayerHudProps {
  mpState: MultiplayerManagerState;
  mpManager: MultiplayerManager;
  phoneOpen?: boolean;
  onHorn: () => void;
  onOpenLobbyModal: () => void;
  onExitToSolo: () => void;
}

export const MultiplayerHud: React.FC<MultiplayerHudProps> = ({
  mpState,
  mpManager,
  phoneOpen = false,
  onHorn,
  onOpenLobbyModal,
  onExitToSolo,
}) => {
  const [chatOpen, setChatOpen] = useState(false);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [customText, setCustomText] = useState('');
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  const room = mpState.room;

  useEffect(() => {
    if (!room) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [room]);

  if (!room || (room.status !== 'countdown' && room.status !== 'playing' && room.status !== 'finished')) {
    return null;
  }

  const players = Object.values(room.players).sort(
    (a, b) => b.earnings - a.earnings || b.deliveries - a.deliveries,
  );
  const myRank = Math.max(1, players.findIndex((p) => p.id === mpState.localPlayerId) + 1);
  const isHost = room.hostId === mpState.localPlayerId;

  const countdownSec =
    room.status === 'countdown' && room.countdownEndsAt
      ? Math.max(0, Math.ceil((room.countdownEndsAt - nowMs) / 1000))
      : 0;

  const roundRemainingSec =
    room.status === 'playing' && room.roundEndsAt
      ? Math.max(0, Math.ceil((room.roundEndsAt - nowMs) / 1000))
      : null;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customText.trim()) return;
    const res = await mpManager.sendQuickChat('text', customText);
    if (!res.ok) {
      setChatNotice(res.error ?? 'Aguarde antes de enviar.');
      window.setTimeout(() => setChatNotice(null), 2500);
    } else {
      setCustomText('');
    }
  };

  const latestChats = room.chat.slice(-4);

  return (
    <>
      {/* Top-Right Compact Multiplayer Bar (positioned cleanly below top-right HUD buttons; hidden while phone overlay is open) */}
      {!phoneOpen && (
        <div className="fixed top-[52px] right-2.5 xl:top-[72px] xl:right-5 z-30 pointer-events-auto flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-950/92 border border-white/15 shadow-xl text-[11px] sm:text-xs text-slate-100 max-w-[95vw]">
        <span className="inline-flex items-center gap-1 font-bold whitespace-nowrap">
          {mpState.connectionStatus === 'reconnecting' ? (
            <WifiOff className="w-3.5 h-3.5 text-red-400" />
          ) : (
            <Wifi className={`w-3.5 h-3.5 ${mpState.isRealOnline ? 'text-emerald-400' : 'text-amber-400'}`} />
          )}
          <span className={mpState.isRealOnline ? 'text-emerald-300' : 'text-amber-300'}>
            {mpState.connectionStatus === 'reconnecting'
              ? 'Reconectando...'
              : mpState.isRealOnline
                ? `Online · ${mpState.pingMs}ms`
                : 'Simulado'}
          </span>
        </span>

        <span aria-hidden="true" className="text-slate-600">·</span>

        <span className="font-mono-tabular font-bold text-white whitespace-nowrap">
          {room.code}
        </span>

        {roundRemainingSec !== null && (
          <>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className={`font-mono-tabular font-extrabold whitespace-nowrap ${roundRemainingSec <= 30 ? 'text-red-400' : 'text-amber-300'}`}>
              {formatTimer(roundRemainingSec)}
            </span>
          </>
        )}

        <span aria-hidden="true" className="text-slate-600">·</span>

        {room.settings.mode === 'cooperativo' ? (
          <span className="font-mono-tabular font-bold text-emerald-400 whitespace-nowrap">
            Caixa: R$ {room.coopPoolMoney.toLocaleString('pt-BR')}
          </span>
        ) : (
          <span className="font-mono-tabular font-bold text-amber-300 whitespace-nowrap">
            #{myRank}/{players.length}
          </span>
        )}

        <button
          type="button"
          onClick={() => setScoreboardOpen((v) => !v)}
          className="ml-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          title="Placar da Sala"
        >
          <Trophy className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Placar</span>
        </button>

        <button
          type="button"
          onClick={() => setChatOpen((v) => !v)}
          className={`px-2 py-1 rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
            chatOpen ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 hover:bg-slate-700 text-sky-300'
          }`}
          title="Chat Rápido & Emotes"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Chat</span>
        </button>

        <button
          type="button"
          onClick={onHorn}
          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          title="Buzinar para jogadores próximos (H)"
          aria-label="Buzinar"
        >
          <Megaphone className="w-3.5 h-3.5 text-amber-400" />
        </button>

        <button
          type="button"
          onClick={onOpenLobbyModal}
          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          title="Configurações da Sala"
          aria-label="Sala Multiplayer"
        >
          <Users className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onExitToSolo}
          className="px-2 py-1 rounded-lg bg-red-950/80 hover:bg-red-900 border border-red-500/35 text-red-200 font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          title="Sair para Single Player (mantém save local)"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Sair</span>
        </button>
        </div>
      )}

      {/* Live Compact Chat Feed (top-right below multiplayer bar) */}
      {latestChats.length > 0 && !chatOpen && !phoneOpen && (
        <div className="hidden sm:flex fixed top-[98px] xl:top-[120px] right-2.5 xl:right-5 z-20 pointer-events-none flex-col items-end gap-1 max-w-[260px]">
          {latestChats.map((msg) => (
            <div
              key={msg.id}
              className="px-2.5 py-1 rounded-lg bg-slate-950/80 border border-white/10 text-[11px] text-slate-100 shadow"
            >
              <span
                className="font-bold mr-1"
                style={{ color: `#${msg.senderColorHex.toString(16).padStart(6, '0')}` }}
              >
                {msg.senderName}:
              </span>
              <span>{msg.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Quick Chat & Emotes Popover */}
      {chatOpen && !phoneOpen && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-5 sm:top-[120px] sm:bottom-auto z-40 pointer-events-auto w-[92vw] max-w-xs rounded-2xl bg-slate-950/95 border border-slate-700 shadow-2xl p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-amber-400">Chat Rápido & Emotes</span>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Fechar chat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
            {room.chat.slice(-10).map((m) => (
              <div key={m.id} className="text-[11px] leading-snug text-slate-200">
                <span
                  className="font-bold mr-1"
                  style={{ color: `#${m.senderColorHex.toString(16).padStart(6, '0')}` }}
                >
                  {m.senderName}:
                </span>
                <span>{m.text}</span>
              </div>
            ))}
          </div>

          {/* One-tap Emotes */}
          <div className="grid grid-cols-6 gap-1">
            {(Object.keys(EMOTE_LABELS) as EmoteId[]).map((eid) => (
              <button
                key={eid}
                type="button"
                onClick={() => mpManager.triggerEmote(eid)}
                title={EMOTE_LABELS[eid].title}
                className="py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-base cursor-pointer"
              >
                {EMOTE_LABELS[eid].symbol}
              </button>
            ))}
          </div>

          {/* Preset safe phrases */}
          <div className="grid grid-cols-2 gap-1.5">
            {QUICK_CHAT_PRESETS.map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={async () => {
                  const res = await mpManager.sendQuickChat('quick', q.label, q.emoteId);
                  if (!res.ok) {
                    setChatNotice(res.error ?? 'Aguarde...');
                    window.setTimeout(() => setChatNotice(null), 2000);
                  }
                }}
                className="px-2 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-left text-[11px] font-semibold text-slate-100 truncate cursor-pointer"
              >
                {q.label}
              </button>
            ))}
          </div>

          {/* Optional moderated short text input */}
          <form onSubmit={handleSendText} className="flex gap-1.5">
            <input
              type="text"
              maxLength={64}
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              placeholder="Mensagem curta..."
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer"
              aria-label="Enviar mensagem"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
          {chatNotice && <div className="text-[11px] text-amber-300">{chatNotice}</div>}
        </div>
      )}

      {/* Countdown Overlay at Depósito São Jorge */}
      {room.status === 'countdown' && (
        <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center">
          <div className="rounded-2xl bg-slate-950/90 border-2 border-amber-400 px-8 py-6 text-center shadow-2xl">
            <div className="text-xs font-bold tracking-wider text-amber-400">
              LARGADA NO DEPÓSITO SÃO JORGE
            </div>
            <div className="font-display text-6xl font-black text-white mt-1 tabular-nums">
              {countdownSec > 0 ? countdownSec : 'VAI!'}
            </div>
            <div className="text-xs text-slate-300 mt-1">
              {room.settings.mode === 'cooperativo'
                ? 'Modo Cooperativo · Entreguem juntos para bater a meta!'
                : 'Modo Competitivo · Disputem os pedidos no celular!'}
            </div>
          </div>
        </div>
      )}

      {/* Live Room Scoreboard Modal */}
      {scoreboardOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-3 pointer-events-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden text-slate-100">
            <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-display text-xl font-extrabold text-white flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-400" />
                  <span>Placar da Sala {room.code}</span>
                </h3>
                <p className="text-xs text-slate-400">
                  {room.settings.mode === 'cooperativo'
                    ? `Caixa Cooperativo: R$ ${room.coopPoolMoney.toLocaleString('pt-BR')} · ${room.coopDeliveries} entregas`
                    : 'Ranking Competitivo em tempo real'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScoreboardOpen(false)}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"
                aria-label="Fechar placar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-3">Entregador</th>
                    <th className="py-2 pr-3 text-right">Entregas</th>
                    <th className="py-2 pr-3 text-right">Ganhos</th>
                    <th className="py-2 pr-3 text-right">XP</th>
                    <th className="py-2 pr-3 text-right">Distância</th>
                    <th className="py-2 text-right">Ping</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono-tabular">
                  {players.map((p, idx) => (
                    <tr
                      key={p.id}
                      className={idx === 0 && room.settings.mode === 'competitivo' ? 'bg-amber-500/10' : ''}
                    >
                      <td className="py-2.5 pr-2 font-bold text-amber-400">
                        {idx === 0 ? <Crown className="w-4 h-4 text-amber-400 inline" /> : `${idx + 1}º`}
                      </td>
                      <td className="py-2.5 pr-3 font-sans">
                        <div className="flex items-center gap-2">
                          <AvatarBadge avatarId={p.avatarId} colorHex={p.colorHex} size={26} />
                          <span className="font-bold text-white truncate max-w-[140px]">
                            {p.name}{p.isBot ? ' (Bot)' : ''}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right text-sky-300 font-bold">{p.deliveries}</td>
                      <td className="py-2.5 pr-3 text-right text-emerald-400 font-bold">
                        R$ {p.earnings.toLocaleString('pt-BR')}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-amber-300">{p.xp}</td>
                      <td className="py-2.5 pr-3 text-right text-slate-300">
                        {p.distanceMeters >= 1000
                          ? `${(p.distanceMeters / 1000).toFixed(1)} km`
                          : `${Math.round(p.distanceMeters)} m`}
                      </td>
                      <td className="py-2.5 text-right text-slate-400">{p.pingMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* End-of-Round Results Overlay */}
      {room.status === 'finished' && room.results && (
        <div className="fixed inset-0 z-50 bg-slate-950/88 backdrop-blur-sm flex items-center justify-center p-3 pointer-events-auto">
          <div className="w-full max-w-xl rounded-2xl bg-slate-900 border-2 border-amber-400/70 shadow-2xl p-5 sm:p-6 space-y-4 text-slate-100">
            <div className="text-center space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400">
                <Award className="w-4 h-4" />
                <span>FIM DA RODADA · SALA {room.code}</span>
              </div>
              <h3 className="font-display text-2xl sm:text-3xl font-black text-white">
                {room.results.mode === 'cooperativo'
                  ? `Equipe arrecadou R$ ${room.results.coopPoolMoney.toLocaleString('pt-BR')}!`
                  : `Vencedor: ${room.results.rankings[0]?.name ?? 'Entregador'}`}
              </h3>
              <p className="text-xs text-slate-400">
                {room.results.mode === 'cooperativo'
                  ? `Total de ${room.results.coopDeliveries} entregas concluídas em conjunto.`
                  : 'Confira o desempenho final de cada entregador.'}
              </p>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {room.results.rankings.map((r, idx) => (
                <div
                  key={r.playerId}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border ${
                    idx === 0
                      ? 'bg-amber-500/15 border-amber-400/50'
                      : 'bg-slate-950/70 border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono-tabular font-black text-sm text-amber-300 w-5">
                      {idx + 1}º
                    </span>
                    <AvatarBadge avatarId={r.avatarId} colorHex={r.colorHex} size={32} />
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-white truncate">
                        {r.name}{r.isBot ? ' (Bot)' : ''}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono-tabular">
                        {r.deliveries} entregas · {r.distanceMeters} m
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular shrink-0">
                    <div className="font-extrabold text-emerald-400 text-sm">
                      R$ {r.earnings.toLocaleString('pt-BR')}
                    </div>
                    <div className="text-[11px] text-amber-300">{r.xp} XP</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={onExitToSolo}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Sair para Single Player (save intacto)
              </button>

              {isHost ? (
                <button
                  type="button"
                  onClick={() => mpManager.endMatchAndReturnToLobby()}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs sm:text-sm inline-flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Voltar ao Lobby</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Aguardando o host voltar ao lobby...</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
