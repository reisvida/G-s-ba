import React, { useState } from 'react';
import {
  Trophy,
  Medal,
  Clock,
  Zap,
  DollarSign,
  MapPin,
  Flame,
  RotateCcw,
  X,
  ChevronRight,
  TrendingUp,
  ShieldCheck,
  Bike,
  Sparkles,
} from 'lucide-react';
import { LeaderboardStats, RouteRecord } from '../types/game';

interface LeaderboardModalProps {
  leaderboard: LeaderboardStats;
  currentDistrict?: string;
  onClose: () => void;
  onFocusRoute?: (route: RouteRecord) => void;
  onResetLeaderboard?: () => void;
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  leaderboard,
  onClose,
  onFocusRoute,
  onResetLeaderboard,
}) => {
  const [activeTab, setActiveTab] = useState<'routes' | 'history' | 'tips'>('routes');
  const [districtFilter, setDistrictFilter] = useState<string>('all');
  const [confirmReset, setConfirmReset] = useState(false);

  const routesList = Object.values(leaderboard.routes || {});

  const filteredRoutes = routesList.filter((r) => {
    if (districtFilter === 'all') return true;
    return (
      r.toDistrict.toLowerCase().includes(districtFilter.toLowerCase()) ||
      r.routeName.toLowerCase().includes(districtFilter.toLowerCase())
    );
  });

  const formatTime = (sec: number | null): string => {
    if (sec === null || !Number.isFinite(sec)) return '--:--';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 10);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms}`;
  };

  const getMedalBadge = (medal: RouteRecord['medal']) => {
    if (medal === 'gold') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-400/50 shadow-[0_0_10px_rgba(251,191,36,0.25)]">
          🥇 Ouro
        </span>
      );
    }
    if (medal === 'silver') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-300/20 text-slate-200 border border-slate-300/40">
          🥈 Prata
        </span>
      );
    }
    if (medal === 'bronze') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-700/20 text-amber-500 border border-amber-700/40">
          🥉 Bronze
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-400 border border-slate-700">
        Sem medalha
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-slate-900 border-2 border-slate-700 shadow-2xl text-slate-100 overflow-hidden">
        {/* Top Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 bg-gradient-to-r from-slate-950 via-slate-900 to-amber-950/30 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400 shadow-inner shrink-0">
              <Trophy className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black tracking-tight text-white flex items-center gap-1.5">
                  Placar de Líderes & Recordes
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-slate-950 uppercase tracking-wider">
                  Local
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">
                Supere seus melhores tempos, acumule medalhas e maximize ganhos por rota
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Placar"
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Overview Stats Ticker Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 sm:p-4 bg-slate-950/50 border-b border-slate-800/80 shrink-0">
          <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
              <Medal className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Medalhas
              </div>
              <div className="text-sm font-extrabold text-amber-300 flex items-center gap-1.5">
                <span>🥇 {leaderboard.totalGoldMedals}</span>
                <span className="text-slate-300">🥈 {leaderboard.totalSilverMedals}</span>
                <span className="text-amber-500">🥉 {leaderboard.totalBronzeMedals}</span>
              </div>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Melhor Tempo Geral
              </div>
              <div className="text-sm font-extrabold text-sky-300">
                {leaderboard.fastestOverallTimeSec !== null
                  ? `${leaderboard.fastestOverallTimeSec.toFixed(1)}s`
                  : '--'}
              </div>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
              <DollarSign className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Maior Pagamento Único
              </div>
              <div className="text-sm font-extrabold text-emerald-400">
                R$ {leaderboard.highestSinglePayout.toLocaleString('pt-BR')}
              </div>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Faturamento Total
              </div>
              <div className="text-sm font-extrabold text-purple-300">
                R$ {leaderboard.totalEarningsAllTime.toLocaleString('pt-BR')}
              </div>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="px-4 pt-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('routes')}
              className={`pb-2.5 px-3 text-xs sm:text-sm font-bold flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'routes'
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Zap className="w-4 h-4" />
              <span>Rotas & Recordes Pessoais</span>
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-800 text-slate-300">
                {routesList.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`pb-2.5 px-3 text-xs sm:text-sm font-bold flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'history'
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>Histórico de Corridas</span>
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-800 text-slate-300">
                {leaderboard.recentRuns.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('tips')}
              className={`pb-2.5 px-3 text-xs sm:text-sm font-bold flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'tips'
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>Dicas de Velocidade</span>
            </button>
          </div>
        </div>

        {/* Tab 1: Rotas & Personal Bests */}
        {activeTab === 'routes' && (
          <div className="flex-1 overflow-y-auto p-3 sm:p-5 flex flex-col gap-3">
            {/* Filter pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              <span className="text-slate-400 font-semibold shrink-0 pr-1">Bairro:</span>
              {[
                { id: 'all', label: 'Todas as Rotas' },
                { id: 'morro', label: 'Morro' },
                { id: 'industrial', label: 'Industrial' },
                { id: 'jardim', label: 'Jardim América' },
                { id: 'vila', label: 'Vila Nova' },
                { id: 'rodovia', label: 'Rodovia' },
              ].map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setDistrictFilter(btn.id)}
                  className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    districtFilter === btn.id
                      ? 'bg-amber-500 text-slate-950 font-bold shadow'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>

            {/* Routes List Cards */}
            <div className="flex flex-col gap-2.5">
              {filteredRoutes.map((route) => {
                const hasRecord = route.bestTimeSec !== null;
                return (
                  <div
                    key={route.routeId}
                    className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-slate-700 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="font-extrabold text-sm sm:text-base text-white">
                          {route.routeName}
                        </span>
                        {getMedalBadge(route.medal)}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-slate-400 mb-2">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-amber-400" />
                          <span>{route.fromDistrict}</span>
                          <span className="text-slate-500">➔</span>
                          <span className="text-slate-200 font-semibold">{route.toDistrict}</span>
                        </span>
                        <span>·</span>
                        <span>{route.totalRuns} entregas feitas</span>
                      </div>

                      {/* Performance Grid for this route */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[10px] text-slate-400 uppercase font-medium">
                            Seu Recorde (PB)
                          </div>
                          <div
                            className={`font-mono text-sm font-extrabold ${
                              hasRecord ? 'text-amber-400' : 'text-slate-500'
                            }`}
                          >
                            {formatTime(route.bestTimeSec)}
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[10px] text-slate-400 uppercase font-medium">
                            Velocidade Média
                          </div>
                          <div className="font-mono text-sm font-extrabold text-sky-400">
                            {route.bestSpeedKmh > 0 ? `${route.bestSpeedKmh.toFixed(1)} km/h` : '--'}
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[10px] text-slate-400 uppercase font-medium">
                            Maior Pagamento
                          </div>
                          <div className="font-mono text-sm font-extrabold text-emerald-400">
                            {route.bestEarnings > 0 ? `R$ ${route.bestEarnings}` : '--'}
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-slate-900/90 border border-slate-800">
                          <div className="text-[10px] text-slate-400 uppercase font-medium">
                            Meta para Ouro 🥇
                          </div>
                          <div className="font-mono text-sm font-bold text-slate-300">
                            &lt; {formatTime(route.goldTimeSec)}
                          </div>
                        </div>
                      </div>

                      {/* Vehicle used info */}
                      {hasRecord && route.bestVehicleName && (
                        <div className="mt-2 text-[11px] text-slate-400 flex items-center gap-1.5">
                          <Bike className="w-3.5 h-3.5 text-amber-400" />
                          <span>Veículo do recorde: <strong className="text-slate-200">{route.bestVehicleName}</strong></span>
                        </div>
                      )}
                    </div>

                    {/* Action Button */}
                    <div className="shrink-0 flex items-center sm:flex-col justify-end gap-2 border-t sm:border-t-0 sm:border-l border-slate-800 pt-2 sm:pt-0 sm:pl-3">
                      <button
                        type="button"
                        onClick={() => onFocusRoute?.(route)}
                        className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow transition-all cursor-pointer"
                      >
                        <span>Competir</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 2: Histórico Recente de Entregas */}
        {activeTab === 'history' && (
          <div className="flex-1 overflow-y-auto p-3 sm:p-5 flex flex-col gap-2.5">
            {leaderboard.recentRuns.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-center text-slate-400">
                <Clock className="w-10 h-10 text-slate-600 mb-2" />
                <p className="font-bold text-sm text-slate-300">Nenhuma entrega registrada ainda</p>
                <p className="text-xs text-slate-500 max-w-sm mt-1">
                  Abra o aplicativo de Pedidos no celular, carregue os botijões e entregue no destino para computar seu primeiro tempo oficial!
                </p>
              </div>
            ) : (
              leaderboard.recentRuns.map((run) => (
                <div
                  key={run.id}
                  className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="font-bold text-white text-sm">{run.routeName}</span>
                      {run.isNewRecord && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-slate-950 uppercase flex items-center gap-1 shadow">
                          <Flame className="w-3 h-3 fill-current" />
                          Novo Recorde!
                        </span>
                      )}
                    </div>

                    <div className="text-slate-400 flex items-center gap-2 flex-wrap text-[11px]">
                      <span>Cliente: <strong className="text-slate-200">{run.clientName}</strong></span>
                      <span>·</span>
                      <span>Bairro: <strong className="text-slate-200">{run.districtName}</strong></span>
                      <span>·</span>
                      <span>Veículo: <strong className="text-slate-200">{run.vehicleName}</strong></span>
                    </div>

                    <div className="mt-1 flex items-center gap-3 text-slate-300 font-mono text-[11px]">
                      <span className="text-amber-400 font-bold">⏱️ {formatTime(run.timeSec)}</span>
                      <span className="text-sky-400">⚡ {run.averageSpeedKmh.toFixed(1)} km/h</span>
                      <span className="text-emerald-400">💰 R$ {run.totalPay}</span>
                      <span>⭐ {run.stars}★</span>
                    </div>
                  </div>

                  <div className="text-right text-[11px] text-slate-500 shrink-0">
                    {new Date(run.timestamp).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: Dicas de Pilotagem & Otimização */}
        {activeTab === 'tips' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col gap-4 text-xs sm:text-sm text-slate-300">
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/30 flex items-start gap-3">
              <Zap className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-bold text-amber-300 text-sm mb-1">Como bater a Meta de Ouro 🥇</h4>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Para conquistar a medalha de ouro, mantenha velocidade alta nas retas, evite colisões com postes e calçadas (que causam frenagem por impacto) e use a buzina para dispersar pedestres que estejam cruzando a rua.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
                <h4 className="font-bold text-white text-xs uppercase tracking-wider mb-1 flex items-center gap-1.5">
                  <Bike className="w-4 h-4 text-sky-400" />
                  Motos nas Vielas do Morro
                </h4>
                <p className="text-xs text-slate-400 leading-relaxed">
                  A Moto CG 125 é o veículo mais ágil para as ladeiras íngremes do Morro da Esperança e vielas estreitas. Veículos de 4 rodas (Kombi e Caminhão) não passam nos becos do morro!
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800">
                <h4 className="font-bold text-white text-xs uppercase tracking-wider mb-1 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Estado do Veículo
                </h4>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Veículos muito danificados perdem aceleração e estabilidade. Faça reparos na Oficina Mecânica para manter seu veículo 100% calibrado nas curvas.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Bottom Footer Actions */}
        <div className="px-4 py-3 sm:px-6 bg-slate-950 border-t border-slate-800 flex items-center justify-between shrink-0">
          <div>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="text-[11px] text-slate-500 hover:text-red-400 flex items-center gap-1 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Zerar recordes</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-red-400 font-bold">Zerar todos os tempos?</span>
                <button
                  type="button"
                  onClick={() => {
                    onResetLeaderboard?.();
                    setConfirmReset(false);
                  }}
                  className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-bold cursor-pointer"
                >
                  Sim
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[11px] cursor-pointer"
                >
                  Não
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
