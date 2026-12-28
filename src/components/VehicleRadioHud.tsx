import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ListMusic,
  Newspaper,
  Radio,
  SkipForward,
  VolumeX,
  X,
} from 'lucide-react';
import { GAS_MARKET_NEWS_CLIPS, RADIO_STATIONS } from '../game/RadioCatalog';
import { RadioStateSnapshot, RadioStationId } from '../types/game';

interface VehicleRadioHudProps {
  radio: RadioStateSnapshot;
  showTouchControls: boolean;
  mobileDrawerOpen: boolean;
  onCloseMobileDrawer: () => void;
  onCycleStation: (dir: 1 | -1) => void;
  onSelectStation: (stationId: RadioStationId) => void;
  onNextContent: () => void;
}

export const VehicleRadioHud: React.FC<VehicleRadioHudProps> = ({
  radio,
  showTouchControls,
  mobileDrawerOpen,
  onCloseMobileDrawer,
  onCycleStation,
  onSelectStation,
  onNextContent,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isOff = radio.stationId === 'off';
  const isNews = radio.isNewsBreak || radio.category === 'news';

  return (
    <>
      {/* Desktop / Tablet Bottom-Center Vehicle Head-Unit Bar */}
      {!showTouchControls && (
        <div className="relative pointer-events-auto flex flex-col items-center">
          {/* Expandable Station & Gas News Selector Popover */}
          {drawerOpen && (
            <div className="mb-2 w-[360px] max-w-[90vw] rounded-xl bg-slate-950/95 border border-white/15 p-3.5 shadow-2xl text-slate-100 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="font-display text-base font-bold tracking-wide text-white">
                    Rádio Veicular · Sintonia FM
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Fechar lista de estações"
                  className="w-7 h-7 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-300 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Selectable Local Stations & Gas News List */}
              <div className="space-y-1.5 max-h-72 overflow-y-auto phone-scroll pr-0.5">
                {RADIO_STATIONS.map((st) => {
                  const active = st.id === radio.stationId;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        onSelectStation(st.id);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2.5 cursor-pointer ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-white'
                          : 'bg-slate-900/85 hover:bg-slate-800/90 border-white/10 text-slate-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <span
                            className={`font-mono-tabular shrink-0 ${
                              st.category === 'news'
                                ? 'text-sky-400'
                                : st.category === 'off'
                                  ? 'text-slate-400'
                                  : 'text-amber-400'
                            }`}
                          >
                            {st.frequency}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">
                            ·
                          </span>
                          <span className="truncate">{st.name}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {st.genre}
                        </div>
                      </div>

                      {active && (
                        <span className="text-[10px] font-bold tracking-wide text-amber-300 whitespace-nowrap shrink-0">
                          SINTONIZADA
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Active Gas Market News Clip Preview or Quick Switch to 94.7 FM */}
              <div className="pt-2 border-t border-slate-800">
                {radio.activeNewsClip ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-sky-400 font-semibold">
                      <span>Plantão do Gás · {radio.activeNewsClip.tag}</span>
                      <button
                        type="button"
                        onClick={onNextContent}
                        className="text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>Próxima notícia</span>
                        <SkipForward className="w-3 h-3" />
                      </button>
                    </div>
                    <p className="text-xs font-semibold text-white leading-snug">
                      {radio.activeNewsClip.headline}
                    </p>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {radio.activeNewsClip.detail}
                    </p>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                    <span className="truncate">
                      {GAS_MARKET_NEWS_CLIPS.length} boletins do mercado de GLP disponíveis
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectStation('noticias_gas')}
                      className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-300 font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Ouvir 94.7 FM
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Compact Head-Unit Bar */}
          <div
            className={`rounded-xl bg-slate-950/90 border px-2.5 py-1.5 shadow-lg flex items-center gap-2 max-w-[490px] ${
              isNews
                ? 'border-sky-400/50'
                : isOff
                  ? 'border-white/15'
                  : 'border-amber-500/35'
            }`}
          >
            <button
              type="button"
              onClick={() => onCycleStation(-1)}
              title="Estação Anterior ([)"
              aria-label="Estação Anterior"
              className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onCycleStation(1)}
              title="Próxima Estação (R)"
              className="min-w-0 flex-1 text-left px-1.5 py-0.5 rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5 text-[11px] leading-tight">
                {isOff ? (
                  <VolumeX className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ) : isNews ? (
                  <Newspaper className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                ) : (
                  <Radio className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}
                <span
                  className={`font-mono-tabular font-bold shrink-0 ${
                    isOff
                      ? 'text-slate-400'
                      : isNews
                        ? 'text-sky-400'
                        : 'text-amber-400'
                  }`}
                >
                  {radio.frequency}
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="font-bold text-white truncate">
                  {radio.stationName}
                </span>
              </div>

              <div className="text-[11px] text-slate-300 truncate mt-0.5 max-w-[285px]">
                {isOff
                  ? 'Pressione R ou clique para ligar o rádio'
                  : radio.nowPlayingTitle}
              </div>
            </button>

            {!isOff && (
              <button
                type="button"
                onClick={onNextContent}
                title={isNews ? 'Próxima Notícia do Gás' : 'Próxima Faixa'}
                aria-label={isNews ? 'Próxima Notícia' : 'Próxima Faixa'}
                className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onCycleStation(1)}
              title="Próxima Estação (R)"
              aria-label="Próxima Estação"
              className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/10 text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              title="Abrir Lista de Estações e Notícias"
              aria-label="Lista de Estações"
              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                drawerOpen
                  ? 'bg-amber-500 border-amber-300 text-slate-950'
                  : 'bg-slate-900 hover:bg-slate-800 border-white/10 text-slate-200'
              }`}
            >
              <ListMusic className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">Estações</span>
              {drawerOpen ? (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Mobile Modal Drawer when opened via Mobile Radio Trigger */}
      {showTouchControls && mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 bg-slate-950/75 flex items-center justify-center p-3 pointer-events-auto">
          <div className="w-full max-w-md max-h-[84vh] overflow-y-auto phone-scroll rounded-xl bg-slate-900 border border-white/15 p-3.5 shadow-2xl text-slate-100 space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-amber-400" />
                <span className="font-display text-lg font-bold text-white">
                  Rádio do Veículo · Sintonia FM
                </span>
              </div>
              <button
                type="button"
                onClick={onCloseMobileDrawer}
                aria-label="Fechar rádio"
                className="w-8 h-8 rounded-lg bg-slate-800 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {radio.activeNewsClip && (
              <div className="rounded-lg bg-slate-950 border border-sky-400/40 p-2.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold text-sky-400">
                  <span>Plantão do Gás · {radio.activeNewsClip.tag}</span>
                  <button
                    type="button"
                    onClick={onNextContent}
                    className="text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Próxima notícia</span>
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-xs font-bold text-white">
                  {radio.activeNewsClip.headline}
                </div>
                <div className="text-[11px] text-slate-300">
                  {radio.activeNewsClip.detail}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {RADIO_STATIONS.map((st) => {
                const active = st.id === radio.stationId;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      onSelectStation(st.id);
                      if (st.id !== 'noticias_gas') {
                        onCloseMobileDrawer();
                      }
                    }}
                    className={`text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer ${
                      active
                        ? 'bg-amber-500/20 border-amber-400 text-white'
                        : 'bg-slate-950/80 border-white/10 text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">
                        <span className="font-mono-tabular text-amber-400 mr-1.5">
                          {st.frequency}
                        </span>
                        {st.shortName}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {st.genre}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
