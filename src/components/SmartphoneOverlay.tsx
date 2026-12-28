import React, { useRef, useState } from 'react';
import {
  Building2,
  Car,
  CreditCard,
  Banknote,
  Fuel,
  MapPin,
  Navigation,
  Package,
  RefreshCw,
  ShoppingBag,
  Users,
  Wrench,
  X,
  Check,
  Lock,
  Sparkles,
  Trophy,
  Medal,
  Clock,
  Zap,
  Award,
  Crown,
  CheckCircle2,
  Gift,
  Star,
  Shield,
  Flame,
  CloudRain,
  Settings,
} from 'lucide-react';
import {
  DEPOT_UPGRADE_TIERS,
  HudSnapshot,
  PhoneAppTab,
  VEHICLE_COLORS,
  VEHICLE_SPECS,
  VehicleTypeId,
} from '../types/game';
import { CITY_LANDMARKS, CITY_PARK_RECT, ROAD_SEGMENTS, WORLD_POIS } from '../game/WorldLayout';
import { RIVER_BOUNDS } from '../game/ProceduralCityGenerator';

interface SmartphoneOverlayProps {
  hud: HudSnapshot;
  ownedIds: VehicleTypeId[];
  onClose: () => void;
  onAcceptOrder: (id: string) => void;
  onCancelOrder: () => void;
  onRefreshOrders: () => void;
  onSetWaypoint: (x: number, z: number, label: string) => void;
  onBuyStock: (qty: number) => void;
  onUpgradeDepot: () => void;
  onHireEmployee: (id: string) => void;
  onBuyBranch: (id: string) => void;
  onSelectOrBuyVehicle: (id: VehicleTypeId) => void;
  onSellVehicle: (id: VehicleTypeId) => void;
  onCustomizeColor: (hex: number) => void;
  onUpgradePart: (part: 'engine' | 'cargo') => void;
  onRefuel: () => void;
  onRepair: () => void;
  onOpenLeaderboard?: () => void;
  onClaimAchievement?: (id: string) => void;
  onOpenMultiplayer?: () => void;
}

export const SmartphoneOverlay: React.FC<SmartphoneOverlayProps> = ({
  hud,
  ownedIds,
  onClose,
  onAcceptOrder,
  onCancelOrder,
  onRefreshOrders,
  onSetWaypoint,
  onBuyStock,
  onUpgradeDepot,
  onHireEmployee,
  onBuyBranch,
  onSelectOrBuyVehicle,
  onSellVehicle,
  onCustomizeColor,
  onUpgradePart,
  onRefuel,
  onRepair,
  onOpenLeaderboard,
  onClaimAchievement,
  onOpenMultiplayer,
}) => {
  const [tab, setTab] = useState<PhoneAppTab>('pedidos');
  const [achFilter, setAchFilter] = useState<'todas' | 'entregas' | 'mecanica' | 'carreira' | 'desafios'>('todas');
  const mapSvgRef = useRef<SVGSVGElement | null>(null);

  const activeVeh = hud.ownedVehicles[hud.activeVehicleId];
  const activeSpec = VEHICLE_SPECS[hud.activeVehicleId];

  const nextDepotTier = DEPOT_UPGRADE_TIERS.find(
    (t) => t.level === hud.company.depotLevel + 1,
  );

  const passivePerCycle =
    hud.company.employees
      .filter((e) => e.hired)
      .reduce((s, e) => s + e.dailyNetProfit, 0) +
    hud.company.branches
      .filter((b) => b.owned)
      .reduce((s, b) => s + b.dailyIncome, 0);

  const handleMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = mapSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const nz = (e.clientY - rect.top) / rect.height;
    // Map viewBox covers -360..375 in X (735m) and -340..340 in Z (680m)
    const wx = Math.round(-360 + nx * 735);
    const wz = Math.round(-340 + nz * 680);
    onSetWaypoint(wx, wz, `Marcador GPS (${wx}, ${wz})`);
  };

  return (
    <div className="fixed inset-y-0 right-0 z-30 w-full sm:w-[390px] xl:w-[410px] p-2 xl:p-4 xl:pt-20 pointer-events-none flex items-end justify-end">
      <div className="pointer-events-auto w-full h-[calc(100vh-1rem)] xl:h-[calc(100vh-6rem)] max-h-[650px] rounded-2xl bg-slate-950 border-2 border-slate-700 shadow-2xl flex flex-col overflow-hidden text-slate-100">
        {/* Smartphone Status Header */}
        <div className="px-3.5 py-2 xl:px-4 xl:py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <div className="text-xs font-bold text-amber-400 tracking-wide">
              ChamaGás OS
            </div>
            <div className="text-[11px] text-slate-400 tabular-nums">
              Saldo: <span className="text-emerald-400 font-bold">R$ {hud.money.toLocaleString('pt-BR')}</span> · Estoque: <span className="text-sky-300 font-semibold">{hud.company.stockFull}/{hud.company.maxStock}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar celular"
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* App Navigation Tabs */}
        <div className="grid grid-cols-6 bg-slate-900/80 border-b border-slate-800 p-1 gap-0.5 xl:gap-1 shrink-0">
          {[
            { id: 'pedidos' as PhoneAppTab, label: 'Pedidos', icon: Package },
            { id: 'mapa' as PhoneAppTab, label: 'Mapa', icon: MapPin },
            { id: 'empresa' as PhoneAppTab, label: 'Empresa', icon: Building2 },
            { id: 'garagem' as PhoneAppTab, label: 'Garagem', icon: Car },
            { id: 'recordes' as PhoneAppTab, label: 'Placar', icon: Trophy },
            {
              id: 'conquistas' as PhoneAppTab,
              label: 'Conquistas',
              icon: Award,
              badge: hud.achievementState?.unclaimedCount,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative py-1.5 px-0.5 rounded-lg text-[10px] xl:text-xs font-semibold flex flex-col items-center gap-0.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5 xl:w-4 xl:h-4 shrink-0" />
                <span className="truncate max-w-full text-center leading-none">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="absolute -top-1 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 text-slate-950 text-[9px] font-black flex items-center justify-center shadow">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* App Content Body */}
        <div className="flex-1 overflow-y-auto phone-scroll p-4 space-y-4">
          {/* 1. PEDIDOS APP */}
          {tab === 'pedidos' && (
            <>
              {hud.multiplayerActive && (
                <div className="rounded-xl bg-sky-950/60 border border-sky-500/40 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-sky-300 truncate">
                      Multiplayer · {hud.multiplayerMode === 'cooperativo' ? 'Cooperativo' : 'Competitivo'}
                    </div>
                    <div className="text-[11px] text-slate-300 truncate">
                      Pedidos sincronizados em tempo real na sala
                    </div>
                  </div>
                  {onOpenMultiplayer && (
                    <button
                      type="button"
                      onClick={onOpenMultiplayer}
                      className="px-2.5 py-1.5 rounded-lg bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/50 text-sky-200 font-bold text-[11px] shrink-0 cursor-pointer"
                    >
                      Ver Sala
                    </button>
                  )}
                </div>
              )}

              {!hud.multiplayerActive && onOpenMultiplayer && (
                <button
                  type="button"
                  onClick={onOpenMultiplayer}
                  className="w-full py-2 px-3 rounded-xl bg-sky-600/25 hover:bg-sky-600/35 border border-sky-400/40 text-sky-200 text-xs font-bold flex items-center justify-between cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Users className="w-4 h-4 text-sky-400" />
                    <span>Jogar Online (Criar / Entrar em Sala)</span>
                  </span>
                  <span className="text-[10px] text-sky-300">Abrir →</span>
                </button>
              )}

              {hud.activeOrder && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-500/50 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-400">
                      Entrega em Andamento
                    </span>
                    <span className="font-mono-tabular text-xs font-bold text-white">
                      {Math.ceil(hud.activeOrder.timeRemainingSec)}s
                    </span>
                  </div>
                  <div className="font-bold text-sm text-white">
                    {hud.activeOrder.clientName}
                  </div>
                  <div className="text-xs text-slate-300">
                    {hud.activeOrder.address}
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-300 pt-1">
                    <span>
                      {hud.activeOrder.productLabel} ·{' '}
                      {hud.activeOrder.paymentMethod === 'dinheiro'
                        ? 'Dinheiro'
                        : 'Cartão'}
                    </span>
                    <span className="font-mono-tabular font-bold text-emerald-400">
                      R$ {hud.activeOrder.reward}
                    </span>
                  </div>
                  <div className="text-[11px] text-amber-200 pt-1">
                    {hud.deliveryPhase === 'TO_DEPOT'
                      ? 'Passo 1: Vá ao Depósito (marcador ciano) e pressione E para carregar o botijão.'
                      : 'Passo 2: Siga até o cliente (marcador vermelho) e pressione E para entregar.'}
                  </div>
                  <button
                    type="button"
                    onClick={onCancelOrder}
                    className="w-full mt-1 py-1.5 rounded-lg bg-slate-900 hover:bg-red-950 border border-slate-700 text-xs font-semibold text-red-300 cursor-pointer"
                  >
                    Cancelar Entrega
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">
                  Pedidos Disponíveis ({hud.availableOrders.length})
                </h3>
                <button
                  type="button"
                  onClick={onRefreshOrders}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Atualizar</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {hud.availableOrders.map((ord) => {
                  const mpMeta = hud.multiplayerOrdersMeta?.[ord.id];
                  const claimedByOther = Boolean(
                    mpMeta?.acceptedByName && mpMeta.status !== 'available',
                  );
                  const disabled = Boolean(hud.activeOrder) || claimedByOther;

                  return (
                    <div
                      key={ord.id}
                      className={`rounded-xl bg-slate-900 border p-3.5 space-y-2 ${
                        claimedByOther ? 'border-sky-500/40 opacity-75' : 'border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-semibold text-amber-400">
                            {ord.missionLabel} · {ord.districtName}
                          </div>
                          <div className="font-bold text-sm text-white">
                            {ord.clientName}
                          </div>
                        </div>
                        <div className="text-right font-mono-tabular">
                          <div className="text-sm font-bold text-emerald-400">
                            R$ {ord.reward}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            +{ord.xpReward} XP
                          </div>
                        </div>
                      </div>

                      <div className="text-xs text-slate-300">{ord.address}</div>

                      <div className="flex items-center justify-between text-xs text-slate-400 pt-1 border-t border-slate-800/80">
                        <span className="font-mono-tabular">
                          {ord.productLabel} · {ord.distanceMeters}m
                        </span>
                        <span className="inline-flex items-center gap-1">
                          {ord.paymentMethod === 'dinheiro' ? (
                            <Banknote className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <CreditCard className="w-3.5 h-3.5 text-sky-400" />
                          )}
                          {ord.paymentMethod === 'dinheiro' ? 'Dinheiro' : 'Cartão'}
                        </span>
                      </div>

                      {ord.isNarrowAlley && (
                        <div className="text-[11px] text-amber-300">
                          Aviso: Endereço em viela estreita (recomendado moto).
                        </div>
                      )}

                      {claimedByOther && mpMeta?.acceptedByName && (
                        <div className="text-[11px] font-bold text-sky-300">
                          Aceito por {mpMeta.acceptedByName}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onAcceptOrder(ord.id)}
                        className={`w-full py-2 rounded-lg text-xs font-bold transition-colors ${
                          disabled
                            ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                        }`}
                      >
                        {claimedByOther
                          ? `Em entrega por ${mpMeta?.acceptedByName ?? 'outro jogador'}`
                          : hud.activeOrder
                            ? 'Conclua a entrega atual primeiro'
                            : 'Aceitar Pedido'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* 2. MAPA APP */}
          {tab === 'mapa' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white">Mapa da Cidade</h3>
                  <p className="text-[11px] text-slate-400 truncate">
                    {hud.currentStreetName} · Toque para marcar GPS
                  </p>
                </div>
                <span className="text-xs font-semibold text-amber-400 shrink-0">
                  {hud.currentDistrictName}
                </span>
              </div>

              <div className="rounded-xl overflow-hidden border border-slate-700 bg-slate-900">
                <svg
                  ref={mapSvgRef}
                  viewBox="-360 -340 735 680"
                  onClick={handleMapClick}
                  className="w-full h-[270px] cursor-crosshair block"
                >
                  <rect x="-360" y="-340" width="735" height="680" fill="#0f172a" />

                  {/* District Subtle Regions */}
                  <rect x="-340" y="-290" width="185" height="300" fill="#1e293b" opacity="0.45" />
                  <rect x="-150" y="-130" width="295" height="165" fill="#1e293b" opacity="0.35" />
                  <rect x="45" y="-290" width="180" height="165" fill="#1e293b" opacity="0.35" />

                  {/* River Channel (Rio da Cidade) */}
                  <rect
                    x={RIVER_BOUNDS.southMinX}
                    y={RIVER_BOUNDS.southMinZ}
                    width={RIVER_BOUNDS.southMaxX - RIVER_BOUNDS.southMinX}
                    height={RIVER_BOUNDS.southMaxZ - RIVER_BOUNDS.southMinZ}
                    fill="#0c4a6e"
                  />
                  <rect
                    x={RIVER_BOUNDS.eastMinX}
                    y={RIVER_BOUNDS.eastMinZ}
                    width={RIVER_BOUNDS.eastMaxX - RIVER_BOUNDS.eastMinX}
                    height={RIVER_BOUNDS.eastMaxZ - RIVER_BOUNDS.eastMinZ}
                    fill="#0c4a6e"
                  />

                  {/* Praça da Matriz */}
                  <rect
                    x={CITY_PARK_RECT.x - CITY_PARK_RECT.w * 0.5}
                    y={CITY_PARK_RECT.z - CITY_PARK_RECT.d * 0.5}
                    width={CITY_PARK_RECT.w}
                    height={CITY_PARK_RECT.d}
                    rx="4"
                    fill="#15803d"
                  />

                  {/* Roads */}
                  {ROAD_SEGMENTS.map((seg) => (
                    <line
                      key={seg.id}
                      x1={seg.x1}
                      y1={seg.z1}
                      x2={seg.x2}
                      y2={seg.z2}
                      stroke={
                        seg.id === 'ew_ponte_rio'
                          ? '#94a3b8'
                          : seg.surface === 'dirt'
                            ? '#9a5b38'
                            : seg.surface === 'alley'
                              ? '#64748b'
                              : '#475569'
                      }
                      strokeWidth={Math.max(4, seg.width)}
                      strokeLinecap="round"
                    />
                  ))}

                  {/* Street Names */}
                  <text x="-105" y="31" fill="#cbd5e1" fontSize="12" fontWeight="600">
                    Rua das Flores
                  </text>
                  <text x="-105" y="-69" fill="#cbd5e1" fontSize="12" fontWeight="600">
                    Av. Central
                  </text>
                  <text x="-105" y="131" fill="#cbd5e1" fontSize="11" fontWeight="600">
                    Rua da Paz
                  </text>
                  <text x="68" y="-268" fill="#cbd5e1" fontSize="11" fontWeight="600">
                    Av. dos Ipês
                  </text>
                  <text x="275" y="-72" fill="#e2e8f0" fontSize="11" fontWeight="700">
                    Ponte
                  </text>
                  <text
                    x="-62"
                    y="-18"
                    fill="#cbd5e1"
                    fontSize="11"
                    fontWeight="600"
                    transform="rotate(-90 -62 -18)"
                  >
                    Av. Brasil
                  </text>
                  <text
                    x="228"
                    y="15"
                    fill="#cbd5e1"
                    fontSize="11"
                    fontWeight="600"
                    transform="rotate(-90 228 15)"
                  >
                    BR-116
                  </text>

                  {/* Neighborhood Labels */}
                  <text x="-250" y="-210" fill="#94a3b8" fontSize="17" fontWeight="700">
                    MORRO
                  </text>
                  <text x="-45" y="-92" fill="#94a3b8" fontSize="16" fontWeight="700">
                    CENTRO
                  </text>
                  <text x="-115" y="195" fill="#94a3b8" fontSize="17" fontWeight="700">
                    VILA NOVA
                  </text>
                  <text x="85" y="-225" fill="#94a3b8" fontSize="16" fontWeight="700">
                    JARDIM VIP
                  </text>
                  <text x="80" y="175" fill="#94a3b8" fontSize="16" fontWeight="700">
                    INDUSTRIAL
                  </text>
                  <text x="25" y="305" fill="#7dd3fc" fontSize="14" fontWeight="700">
                    RIO AZUL
                  </text>

                  {/* Civic Landmarks */}
                  {CITY_LANDMARKS.filter((l) => l.kind === 'church' || l.kind === 'school' || l.kind === 'plaza').map((lm) => (
                    <g key={lm.id}>
                      <rect
                        x={lm.x - 7}
                        y={lm.z - 7}
                        width={14}
                        height={14}
                        rx="3"
                        fill={lm.kind === 'church' ? '#a855f7' : lm.kind === 'school' ? '#0ea5e9' : '#22c55e'}
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      />
                      <text
                        x={lm.x}
                        y={lm.z + 20}
                        textAnchor="middle"
                        fill="#e2e8f0"
                        fontSize="10"
                        fontWeight="700"
                      >
                        {lm.shortLabel}
                      </text>
                    </g>
                  ))}

                  {/* Parked Fleet Vehicles */}
                  {hud.parkedVehicles.map((pv) => (
                    <g key={pv.typeId}>
                      <rect
                        x={pv.x - 6}
                        y={pv.z - 6}
                        width={12}
                        height={12}
                        rx="2.5"
                        fill={pv.isMoto ? '#38bdf8' : '#fb923c'}
                        stroke="#0f172a"
                        strokeWidth="1.8"
                      />
                      <text
                        x={pv.x}
                        y={pv.z - 9}
                        textAnchor="middle"
                        fill={pv.isMoto ? '#7dd3fc' : '#fdba74'}
                        fontSize="9"
                        fontWeight="700"
                      >
                        {pv.isMoto ? 'MOTO' : 'PICAPE'}
                      </text>
                    </g>
                  ))}

                  {/* POIs */}
                  {WORLD_POIS.filter((p) => p.type !== 'speed_camera').map((p) => (
                    <circle
                      key={p.id}
                      cx={p.x}
                      cy={p.z}
                      r={10}
                      fill={
                        p.type === 'depot'
                          ? '#f97316'
                          : p.type === 'gas_station'
                            ? '#22c55e'
                            : p.type === 'workshop'
                              ? '#eab308'
                              : '#3b82f6'
                      }
                      stroke="#ffffff"
                      strokeWidth="2.5"
                    />
                  ))}

                  {/* Active Target or Custom Waypoint */}
                  {hud.activeOrder && (
                    <circle
                      cx={
                        hud.deliveryPhase === 'TO_DEPOT'
                          ? -120
                          : hud.activeOrder.targetX
                      }
                      cy={
                        hud.deliveryPhase === 'TO_DEPOT'
                          ? 91
                          : hud.activeOrder.targetZ
                      }
                      r={14}
                      fill={hud.deliveryPhase === 'TO_DEPOT' ? '#06b6d4' : '#ef4444'}
                      stroke="#ffffff"
                      strokeWidth="3"
                    />
                  )}
                  {hud.customWaypoint && !hud.activeOrder && (
                    <circle
                      cx={hud.customWaypoint.x}
                      cy={hud.customWaypoint.z}
                      r={13}
                      fill="#38bdf8"
                      stroke="#ffffff"
                      strokeWidth="3"
                    />
                  )}

                  {/* Player Position */}
                  <circle
                    cx={hud.playerPos.x}
                    cy={hud.playerPos.z}
                    r={11}
                    fill="#facc15"
                    stroke="#0f172a"
                    strokeWidth="3"
                  />
                </svg>
              </div>

              {/* Legend & Quick GPS Shortcuts */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onSetWaypoint(-120, 91, 'Depósito São Jorge')}
                  className="p-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center gap-2 text-left cursor-pointer"
                >
                  <Navigation className="w-4 h-4 text-orange-400 shrink-0" />
                  <span>Depósito Matriz</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetWaypoint(-24, 66, 'Posto PetroBrasil')}
                  className="p-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center gap-2 text-left cursor-pointer"
                >
                  <Fuel className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Posto Combustível</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetWaypoint(-124, 164, 'Oficina do Beto')}
                  className="p-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center gap-2 text-left cursor-pointer"
                >
                  <Wrench className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Oficina Mecânica</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetWaypoint(184, 196, 'Atacadão do Gás')}
                  className="p-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center gap-2 text-left cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Atacadão (Envase)</span>
                </button>
              </div>
            </div>
          )}

          {/* 3. EMPRESA & BANCO APP */}
          {tab === 'empresa' && (
            <div className="space-y-4">
              {/* Financial Summary */}
              <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5">
                <div className="text-xs text-slate-400">Caixa da Distribuidora</div>
                <div className="font-mono-tabular text-2xl font-extrabold text-emerald-400 mt-0.5">
                  R$ {hud.money.toLocaleString('pt-BR')}
                </div>
                <div className="mt-2 pt-2 border-t border-slate-800 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-slate-400">Entregas</div>
                    <div className="font-mono-tabular font-bold text-white">
                      {hud.company.totalDeliveriesCompleted}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Receita Total</div>
                    <div className="font-mono-tabular font-bold text-white">
                      R$ {hud.company.totalRevenue.toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Renda Passiva</div>
                    <div className="font-mono-tabular font-bold text-amber-400">
                      +R$ {passivePerCycle}/ciclo
                    </div>
                  </div>
                </div>
              </div>

              {/* Depot Stock & Expansion */}
              <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">
                    Estoque do Depósito (Nível {hud.company.depotLevel})
                  </span>
                  <span className="font-mono-tabular text-xs font-bold text-sky-400">
                    {hud.company.stockFull} / {hud.company.maxStock} cheios
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-sky-500"
                    style={{
                      width: `${Math.min(100, (hud.company.stockFull / hud.company.maxStock) * 100)}%`,
                    }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onBuyStock(5)}
                    className="py-2 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer"
                  >
                    +5 Botijões (R$ 310)
                  </button>
                  <button
                    type="button"
                    onClick={() => onBuyStock(15)}
                    className="py-2 px-2.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold cursor-pointer"
                  >
                    +15 Botijões (R$ 930)
                  </button>
                </div>

                {nextDepotTier && (
                  <button
                    type="button"
                    onClick={onUpgradeDepot}
                    className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                  >
                    Expandir para {nextDepotTier.name} ({nextDepotTier.maxStock} un) · R${' '}
                    {nextDepotTier.upgradeCost.toLocaleString('pt-BR')}
                  </button>
                )}
              </div>

              {/* Hire Drivers */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-amber-400" />
                    <span>Entregadores (Entregas Automáticas)</span>
                  </span>
                  {hud.level < 3 && (
                    <span className="text-[11px] text-amber-400">Requer Nível 3</span>
                  )}
                </div>

                {hud.company.employees.map((emp) => (
                  <div
                    key={emp.id}
                    className="rounded-lg bg-slate-900 border border-slate-800 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-bold text-white">{emp.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {emp.vehicleLabel} · +R$ {emp.dailyNetProfit}/ciclo
                      </div>
                    </div>
                    {emp.hired ? (
                      <span className="text-xs font-bold text-emerald-400 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Ativo
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onHireEmployee(emp.id)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer shrink-0"
                      >
                        R$ {emp.hireCost}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Buy Regional Branches */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-white">
                  Expansão de Território (Filiais)
                </div>
                {hud.company.branches.map((br) => (
                  <div
                    key={br.id}
                    className="rounded-lg bg-slate-900 border border-slate-800 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-bold text-white">{br.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {br.districtName} · +R$ {br.dailyIncome}/ciclo
                      </div>
                    </div>
                    {br.owned ? (
                      <span className="text-xs font-bold text-emerald-400 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Própria
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onBuyBranch(br.id)}
                        className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer shrink-0"
                      >
                        R$ {br.price.toLocaleString('pt-BR')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. GARAGEM & PERSONALIZAÇÃO APP */}
          {tab === 'garagem' && (
            <div className="space-y-4">
              {/* Active Vehicle Customization & Maintenance */}
              <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] text-amber-400 font-semibold">
                      Veículo Atual
                    </div>
                    <div className="text-sm font-bold text-white">
                      {activeSpec.name}
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular text-xs">
                    <div className="text-slate-300">
                      Carga: {hud.loadedCylinders}/{hud.maxCargoCapacity}
                    </div>
                    <div className="text-slate-400">
                      Comb: {hud.fuel}% · Lat: {hud.health}%
                    </div>
                  </div>
                </div>

                {/* Quick Roadside Service */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={onRefuel}
                    className="py-2 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Fuel className="w-3.5 h-3.5" />
                    <span>Abastecer</span>
                  </button>
                  <button
                    type="button"
                    onClick={onRepair}
                    className="py-2 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-amber-300 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>Reparar</span>
                  </button>
                </div>

                {/* Paint Color Swatches */}
                <div>
                  <div className="text-xs font-semibold text-slate-400 mb-1.5">
                    Pintura (R$ 120)
                  </div>
                  <div className="flex items-center gap-2">
                    {VEHICLE_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        title={c.name}
                        onClick={() => onCustomizeColor(c.hex)}
                        className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                          activeVeh.colorHex === c.hex
                            ? 'border-white scale-110'
                            : 'border-slate-700'
                        }`}
                        style={{ backgroundColor: c.css }}
                      />
                    ))}
                  </div>
                </div>

                {/* Performance Upgrades */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={activeVeh.engineLevel >= 3}
                    onClick={() => onUpgradePart('engine')}
                    className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                  >
                    {activeVeh.engineLevel >= 3
                      ? 'Motor Máximo (Nv.3)'
                      : `Motor Nv.${activeVeh.engineLevel + 1} (R$ ${
                          activeVeh.engineLevel === 1 ? 650 : 1450
                        })`}
                  </button>
                  <button
                    type="button"
                    disabled={activeVeh.cargoLevel >= 3}
                    onClick={() => onUpgradePart('cargo')}
                    className="py-2 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                  >
                    {activeVeh.cargoLevel >= 3
                      ? 'Carga Máxima (Nv.3)'
                      : `Suporte +1 (R$ ${
                          activeVeh.cargoLevel === 1 ? 650 : 1450
                        })`}
                  </button>
                </div>
              </div>

              {/* Fleet Dealership Catalog (All 6 Vehicles) */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold text-white">
                  Concessionária & Frota ({Object.keys(VEHICLE_SPECS).length} Veículos)
                </div>

                {(Object.keys(VEHICLE_SPECS) as VehicleTypeId[]).map((id) => {
                  const spec = VEHICLE_SPECS[id];
                  const isOwned = ownedIds.includes(id);
                  const isSelected = hud.activeVehicleId === id && hud.inVehicle;
                  const unlocked = hud.level >= spec.unlockLevel;
                  const vehState = hud.ownedVehicles[id];
                  const parkedInfo = hud.parkedVehicles.find((pv) => pv.typeId === id);

                  return (
                    <div
                      key={id}
                      className={`rounded-xl border p-3 space-y-2 ${
                        isSelected
                          ? 'bg-amber-500/15 border-amber-500'
                          : 'bg-slate-900 border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-semibold text-sky-400">
                            {spec.category} · Nível {spec.unlockLevel}
                          </div>
                          <div className="text-sm font-bold text-white">
                            {spec.name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {spec.subtitle}
                          </div>
                        </div>
                        <div className="text-right font-mono-tabular">
                          {isOwned ? (
                            <span className="text-xs font-bold text-emerald-400">
                              Na Garagem
                            </span>
                          ) : (
                            <span className="text-xs font-bold text-amber-400">
                              R$ {spec.price.toLocaleString('pt-BR')}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1 text-[11px] text-slate-300 font-mono-tabular bg-slate-950/60 rounded-lg p-2">
                        <div>Vel: {spec.maxSpeedKmh} km/h</div>
                        <div>Carga: {spec.cargoCapacity} bot.</div>
                        <div>Cons: {spec.fuelConsumption}%</div>
                      </div>

                      {isOwned && vehState && (
                        <div className="text-[10.5px] text-slate-300 bg-slate-950/45 border border-slate-800/80 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                          <span className="truncate">
                            {isSelected
                              ? 'Em uso agora'
                              : parkedInfo
                                ? `Estacionado · ${parkedInfo.streetName}`
                                : 'Na Garagem'}
                          </span>
                          <span className="font-mono-tabular shrink-0 text-emerald-300">
                            ⛽ {Math.round(vehState.fuel)}% · 🛠 {Math.round(vehState.health)}%
                          </span>
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        {!unlocked ? (
                          <div className="w-full py-1.5 rounded-lg bg-slate-800 text-slate-400 text-xs font-semibold flex items-center justify-center gap-1.5">
                            <Lock className="w-3.5 h-3.5" />
                            <span>Desbloqueia no Nível {spec.unlockLevel}</span>
                          </div>
                        ) : isSelected ? (
                          <div className="w-full py-1.5 rounded-lg bg-amber-500/20 text-amber-300 text-xs font-bold text-center">
                            Em Uso Agora
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onSelectOrBuyVehicle(id)}
                              className="flex-1 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                            >
                              {isOwned
                                ? 'Chamar / Dirigir'
                                : `Comprar (R$ ${spec.price.toLocaleString('pt-BR')})`}
                            </button>
                            {isOwned && spec.price > 0 && (
                              <button
                                type="button"
                                onClick={() => onSellVehicle(id)}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-red-950 text-red-300 text-xs font-semibold cursor-pointer"
                              >
                                Vender
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 5. PLACAR & RECORDES APP */}
          {tab === 'recordes' && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-950 border border-amber-500/30 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <Trophy className="w-4 h-4 text-amber-400" />
                    <span>Seus Melhores Tempos (PBs)</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Medalhas: 🥇 {hud.leaderboard.totalGoldMedals} · 🥈 {hud.leaderboard.totalSilverMedals} · 🥉 {hud.leaderboard.totalBronzeMedals}
                  </div>
                </div>

                {onOpenLeaderboard && (
                  <button
                    type="button"
                    onClick={onOpenLeaderboard}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] shadow cursor-pointer shrink-0"
                  >
                    Painel Geral
                  </button>
                )}
              </div>

              {/* Quick Route Cards */}
              <div className="space-y-2">
                {Object.values(hud.leaderboard.routes || {}).map((r) => {
                  const formatSec = (sec: number | null) => {
                    if (sec === null) return '--:--';
                    const m = Math.floor(sec / 60);
                    const s = Math.floor(sec % 60);
                    const ms = Math.floor((sec % 1) * 10);
                    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms}`;
                  };

                  return (
                    <div
                      key={r.routeId}
                      className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                          <span>{r.routeName}</span>
                          {r.medal === 'gold' && <span title="Ouro">🥇</span>}
                          {r.medal === 'silver' && <span title="Prata">🥈</span>}
                          {r.medal === 'bronze' && <span title="Bronze">🥉</span>}
                        </div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5 font-mono">
                          <span className="text-amber-400 font-bold">
                            PB: {formatSec(r.bestTimeSec)}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span className="text-slate-300">
                            Meta Ouro: &lt; {formatSec(r.goldTimeSec)}
                          </span>
                        </div>
                      </div>

                      <div className="text-right text-[11px] font-mono shrink-0">
                        <div className="text-emerald-400 font-bold">
                          {r.bestEarnings > 0 ? `R$ ${r.bestEarnings}` : '--'}
                        </div>
                        <div className="text-[10px] text-sky-400">
                          {r.bestSpeedKmh > 0 ? `${r.bestSpeedKmh} km/h` : ''}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Recent Run Ticker */}
              {hud.leaderboard.recentRuns.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-900/50 border border-slate-800/80 space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-sky-400" />
                    <span>Última Entrega</span>
                  </div>
                  {(() => {
                    const last = hud.leaderboard.recentRuns[0];
                    return (
                      <div className="text-[11px] text-slate-300 flex items-center justify-between">
                        <span className="truncate max-w-[170px]">{last.routeName}</span>
                        <span className="font-mono text-amber-400 font-bold">{last.timeSec.toFixed(1)}s (R$ {last.totalPay})</span>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* 6. CONQUISTAS & MARCOS APP */}
          {tab === 'conquistas' && (
            <div className="space-y-3">
              {/* Header Status Card */}
              <div className="p-3.5 rounded-xl bg-gradient-to-r from-amber-950/50 via-slate-900 to-emerald-950/30 border border-amber-500/40 shadow-lg">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400">
                      <Award className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-1.5">
                        <span>Marcos & Conquistas</span>
                      </h3>
                      <p className="text-[11px] text-slate-300">
                        {hud.achievementState?.totalUnlocked ?? 0} de {Object.keys(hud.achievementState?.achievements ?? {}).length} desbloqueadas
                      </p>
                    </div>
                  </div>

                  {hud.achievementState?.unclaimedCount ? (
                    <span className="px-2 py-1 rounded-lg bg-emerald-500 text-slate-950 text-[10px] font-black uppercase tracking-wider animate-pulse shadow">
                      {hud.achievementState.unclaimedCount} para resgatar
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-400 font-mono">
                      {Math.round(((hud.achievementState?.totalUnlocked ?? 0) / Math.max(1, Object.keys(hud.achievementState?.achievements ?? {}).length)) * 100)}% concluído
                    </span>
                  )}
                </div>

                {/* Progress bar */}
                <div className="w-full h-1.5 rounded-full bg-slate-800 mt-2.5 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-amber-400 to-emerald-400"
                    style={{
                      width: `${Math.round(((hud.achievementState?.totalUnlocked ?? 0) / Math.max(1, Object.keys(hud.achievementState?.achievements ?? {}).length)) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              {/* Category Filter Pills */}
              <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[11px]">
                {[
                  { id: 'todas', label: 'Todas' },
                  { id: 'entregas', label: 'Entregas' },
                  { id: 'mecanica', label: 'Mecânica' },
                  { id: 'carreira', label: 'Carreira' },
                  { id: 'desafios', label: 'Desafios' },
                ].map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setAchFilter(btn.id as typeof achFilter)}
                    className={`px-2.5 py-1 rounded-lg font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      achFilter === btn.id
                        ? 'bg-amber-500 text-slate-950 shadow'
                        : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>

              {/* Achievements Cards List */}
              <div className="space-y-2.5">
                {Object.values(hud.achievementState?.achievements ?? {})
                  .filter((ach) => achFilter === 'todas' || ach.category === achFilter)
                  .map((ach) => {
                    const progressPct = Math.min(100, Math.round((ach.currentProgress / Math.max(1, ach.targetProgress)) * 100));

                    const getBadgeIcon = (name: string) => {
                      switch (name) {
                        case 'Crown':
                          return <Crown className="w-4 h-4 text-amber-400" />;
                        case 'Wrench':
                        case 'Settings':
                          return <Wrench className="w-4 h-4 text-sky-400" />;
                        case 'Car':
                          return <Car className="w-4 h-4 text-emerald-400" />;
                        case 'CloudRain':
                          return <CloudRain className="w-4 h-4 text-sky-300" />;
                        case 'Flame':
                          return <Flame className="w-4 h-4 text-orange-400" />;
                        case 'Users':
                          return <Users className="w-4 h-4 text-purple-400" />;
                        case 'Zap':
                          return <Zap className="w-4 h-4 text-amber-300" />;
                        case 'Trophy':
                          return <Trophy className="w-4 h-4 text-amber-400" />;
                        case 'Building2':
                          return <Building2 className="w-4 h-4 text-emerald-400" />;
                        case 'Package':
                        default:
                          return <Package className="w-4 h-4 text-amber-400" />;
                      }
                    };

                    return (
                      <div
                        key={ach.id}
                        className={`p-3 rounded-xl border transition-all ${
                          ach.unlocked
                            ? ach.claimed
                              ? 'bg-slate-900/90 border-slate-700/80 shadow'
                              : 'bg-slate-900 border-amber-400/80 shadow-[0_0_15px_rgba(251,191,36,0.15)] ring-1 ring-amber-400/50'
                            : 'bg-slate-950/60 border-slate-800/80 opacity-80'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                              ach.unlocked
                                ? 'bg-amber-500/20 border-amber-400/50'
                                : 'bg-slate-900 border-slate-800 text-slate-600'
                            }`}
                          >
                            {getBadgeIcon(ach.iconName)}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h4
                                className={`text-xs font-bold ${
                                  ach.unlocked ? 'text-white' : 'text-slate-300'
                                }`}
                              >
                                {ach.title}
                              </h4>
                              {ach.rewardTitle && (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-purple-500/30 text-purple-300 border border-purple-400/40">
                                  {ach.rewardTitle}
                                </span>
                              )}
                            </div>

                            <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                              {ach.description}
                            </p>

                            {/* Progress bar */}
                            <div className="mt-2 space-y-1">
                              <div className="flex items-center justify-between text-[10px] font-mono">
                                <span className="text-slate-400">
                                  Progresso: <strong className="text-slate-200">{ach.currentProgress}</strong> / {ach.targetProgress} {ach.progressUnit ?? ''}
                                </span>
                                <span className={ach.unlocked ? 'text-amber-400 font-bold' : 'text-slate-500'}>
                                  {progressPct}%
                                </span>
                              </div>
                              <div className="w-full h-1 rounded-full bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full ${
                                    ach.unlocked
                                      ? 'bg-amber-400'
                                      : 'bg-slate-600'
                                  }`}
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                            </div>

                            {/* Rewards & Action row */}
                            <div className="mt-2.5 pt-2 border-t border-slate-800/70 flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2 text-[10px] font-mono">
                                <span className="text-emerald-400 font-bold">
                                  +R$ {ach.rewardCash.toLocaleString('pt-BR')}
                                </span>
                                <span className="text-slate-500">·</span>
                                <span className="text-sky-400 font-bold">
                                  +{ach.rewardXp} XP
                                </span>
                              </div>

                              <div>
                                {ach.unlocked ? (
                                  ach.claimed ? (
                                    <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-400">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Bônus Resgatado</span>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => onClaimAchievement?.(ach.id)}
                                      className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-black text-[11px] shadow flex items-center gap-1 cursor-pointer"
                                    >
                                      <Gift className="w-3.5 h-3.5" />
                                      <span>Resgatar Bônus</span>
                                    </button>
                                  )
                                ) : (
                                  <div className="flex items-center gap-1 text-[10px] text-slate-500">
                                    <Lock className="w-3 h-3" />
                                    <span>Bloqueada</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
