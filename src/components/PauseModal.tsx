import React, { useState } from 'react';
import {
  Camera,
  Check,
  ChevronRight,
  CloudRain,
  Compass,
  Eye,
  Gamepad2,
  Moon,
  Music,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
  Zap,
  ZoomIn,
} from 'lucide-react';
import {
  CameraMode,
  CameraSettings,
  GraphicsPreset,
  GraphicsSettings,
  WeatherType,
} from '../types/game';
import { PWAInstallButton } from './PWAInstallModal';

interface PauseModalProps {
  muted: boolean;
  musicEnabled: boolean;
  weather: WeatherType;
  showTouchControls: boolean;
  sensitivity: number;
  cameraMode: CameraMode;
  cameraSettings: CameraSettings;
  onResume: () => void;
  onToggleMute: () => void;
  onToggleMusic: () => void;
  onToggleTouchControls: () => void;
  onSetSensitivity: (val: number) => void;
  onSetCameraMode: (mode: CameraMode) => void;
  onUpdateCameraSettings: (patch: Partial<CameraSettings>) => void;
  onResetCamera: () => void;
  onSetTime: (hour: number) => void;
  onSetWeather: (w: WeatherType) => void;
  cinematicMode?: boolean;
  onToggleCinematicMode?: () => void;
  graphicsSettings?: GraphicsSettings;
  fpsEstimate?: number;
  onSetGraphicsPreset?: (preset: GraphicsPreset) => void;
  onUpdateGraphicsSettings?: (patch: Partial<GraphicsSettings>) => void;
  onResetCareer: () => void;
}

type TabType = 'camera' | 'graphics' | 'audio' | 'environment';

export const PauseModal: React.FC<PauseModalProps> = ({
  muted,
  musicEnabled,
  weather,
  showTouchControls,
  sensitivity,
  cameraMode,
  cameraSettings,
  onResume,
  onToggleMute,
  onToggleMusic,
  onToggleTouchControls,
  onSetSensitivity,
  onSetCameraMode,
  onUpdateCameraSettings,
  onResetCamera,
  onSetTime,
  onSetWeather,
  cinematicMode = true,
  onToggleCinematicMode,
  graphicsSettings,
  fpsEstimate = 60,
  onSetGraphicsPreset,
  onUpdateGraphicsSettings,
  onResetCareer,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('camera');
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-xl max-h-[92vh] flex flex-col rounded-2xl bg-slate-900/95 border border-slate-700/80 shadow-2xl text-slate-100 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-950/40">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-wide text-white flex items-center gap-2">
                Pausa & Configurações
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400">
                Ajuste câmera, sensibilidade, áudio e clima
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onResume();
            }}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-black text-sm flex items-center gap-2 shadow-lg shadow-amber-500/25 transition-transform active:scale-95 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-slate-950" />
            <span>Continuar</span>
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950/60 p-1.5 gap-1 text-[11px] sm:text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('camera')}
            className={`py-2 px-1.5 sm:px-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'camera'
                ? 'bg-amber-500/20 border border-amber-500/60 text-amber-300 font-bold shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Câmera</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('graphics')}
            className={`py-2 px-1.5 sm:px-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'graphics'
                ? 'bg-amber-500/20 border border-amber-500/60 text-amber-300 font-bold shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Gráficos</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audio')}
            className={`py-2 px-1.5 sm:px-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'audio'
                ? 'bg-amber-500/20 border border-amber-500/60 text-amber-300 font-bold shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Áudio</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('environment')}
            className={`py-2 px-1.5 sm:px-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'environment'
                ? 'bg-amber-500/20 border border-amber-500/60 text-amber-300 font-bold shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <Sun className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Clima</span>
          </button>
        </div>

        {/* Tab Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 text-sm">
          {/* TAB 1: CAMERA & CONTROLS */}
          {activeTab === 'camera' && (
            <div className="space-y-4">
              {/* Camera Mode Selector */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5" /> Modo de Visualização
                  </span>
                  <span className="text-[11px] font-mono-tabular px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                    {cameraMode}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'THIRD_PERSON', label: '3ª Pessoa Padrão', desc: 'GTA Clássico' },
                    { id: 'THIRD_PERSON_CLOSE', label: '3ª Perto / Ombro', desc: 'Aproximada' },
                    { id: 'FIRST_PERSON', label: '1ª Pessoa Real', desc: 'Visão dos Olhos' },
                    { id: 'HOOD', label: 'Capô / Para-brisa', desc: 'Frente' },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onSetCameraMode(mode.id as CameraMode)}
                      className={`p-2 rounded-lg border text-left flex flex-col justify-between transition-all cursor-pointer ${
                        cameraMode === mode.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200 ring-1 ring-amber-400/50'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <span className="text-xs font-bold leading-tight">{mode.label}</span>
                      <span className="text-[10px] text-slate-400 mt-1">{mode.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Sensitivity Control with Slider + Presets */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5" /> Sensibilidade do Giro 360°
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Arrasto na tela do celular e mouse
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-mono-tabular text-base font-black text-amber-300">
                      {sensitivity.toFixed(1)}x
                    </span>
                  </div>
                </div>

                {/* Slider */}
                <input
                  type="range"
                  min="0.2"
                  max="3.0"
                  step="0.1"
                  value={sensitivity}
                  onChange={(e) => onSetSensitivity(parseFloat(e.target.value))}
                  className="w-full accent-amber-400 h-2 bg-slate-800 rounded-lg cursor-pointer"
                />

                {/* Quick Presets */}
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { val: 0.5, label: '0.5x Suave' },
                    { val: 1.0, label: '1.0x Normal' },
                    { val: 1.6, label: '1.6x Rápida' },
                    { val: 2.4, label: '2.4x Ultra' },
                  ].map((preset) => (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() => onSetSensitivity(preset.val)}
                      className={`py-1.5 px-2 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                        Math.abs(sensitivity - preset.val) < 0.12
                          ? 'bg-amber-500/25 border-amber-400 text-amber-300 shadow-sm'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Auto-Center vs Free Camera Orbit */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5 text-amber-400" /> Auto-Alinhar Câmera ao Acelerar
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {cameraSettings.autoCenter
                      ? 'Ativado: a câmera força o retorno atrás do veículo após girar'
                      : 'Desativado (Livre 360°): a câmera NUNCA trava nem briga com seu giro'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCameraSettings({ autoCenter: !cameraSettings.autoCenter })
                  }
                  className={`px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                    cameraSettings.autoCenter
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  }`}
                >
                  {cameraSettings.autoCenter ? 'Ligado' : 'Livre 360°'}
                </button>
              </div>

              {/* Distance Zoom & Touch Buttons Visibility */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Distance Zoom */}
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <ZoomIn className="w-3.5 h-3.5 text-amber-400" /> Distância do Zoom
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      { val: 0.8, label: '0.8x' },
                      { val: 1.0, label: '1.0x' },
                      { val: 1.25, label: '1.25x' },
                      { val: 1.5, label: '1.5x' },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => onUpdateCameraSettings({ distanceZoom: opt.val })}
                        className={`py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                          Math.abs((cameraSettings.distanceZoom || 1.0) - opt.val) < 0.05
                            ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Touch Rotation Buttons Toggle */}
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Gamepad2 className="w-3.5 h-3.5 text-amber-400" /> Botões ⟲ 👁️ ⟳ 🎯 na Tela
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCameraSettings({
                          showTouchRotateButtons: !cameraSettings.showTouchRotateButtons,
                        })
                      }
                      className={`flex-1 py-1.5 px-2 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                        cameraSettings.showTouchRotateButtons !== false
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {cameraSettings.showTouchRotateButtons !== false
                        ? 'Visíveis na Tela'
                        : 'Ocultos'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Inversion Toggles & Reset Camera */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-bold text-white mb-2">Eixos & Alinhamento Rápido</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCameraSettings({ invertY: !cameraSettings.invertY })
                    }
                    className={`p-2 rounded-lg border text-xs font-semibold flex items-center justify-between cursor-pointer ${
                      cameraSettings.invertY
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <span>Inverter Eixo Y</span>
                    <span className="font-mono text-[10px]">{cameraSettings.invertY ? 'SIM' : 'NÃO'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCameraSettings({ invertX: !cameraSettings.invertX })
                    }
                    className={`p-2 rounded-lg border text-xs font-semibold flex items-center justify-between cursor-pointer ${
                      cameraSettings.invertX
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <span>Inverter Eixo X</span>
                    <span className="font-mono text-[10px]">{cameraSettings.invertX ? 'SIM' : 'NÃO'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onResetCamera();
                      onUpdateCameraSettings({
                        sensitivity: 1.0,
                        invertX: false,
                        invertY: false,
                        autoCenter: false,
                        distanceZoom: 1.0,
                        showTouchRotateButtons: true,
                      });
                      onSetSensitivity(1.0);
                    }}
                    className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-xs text-amber-400 font-semibold flex items-center justify-center gap-1.5 cursor-pointer col-span-2 sm:col-span-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Redefinir Padrões</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: GRAPHICS & QUALITY */}
          {activeTab === 'graphics' && graphicsSettings && (
            <div className="space-y-4">
              {/* Quality Presets */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5" /> Qualidade Gráfica
                  </span>
                  <span className="text-[11px] font-mono-tabular px-2 py-0.5 rounded bg-slate-800 text-emerald-300 font-bold">
                    {fpsEstimate} FPS
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: 'auto' as GraphicsPreset, label: 'Automática', desc: 'Ajusta pelo FPS' },
                    { id: 'low' as GraphicsPreset, label: 'Baixa', desc: 'Máx. fluidez' },
                    { id: 'medium' as GraphicsPreset, label: 'Média', desc: 'Equilibrada' },
                    { id: 'high' as GraphicsPreset, label: 'Alta', desc: 'Visual completo' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onSetGraphicsPreset?.(p.id)}
                      className={`p-2.5 rounded-lg border text-left flex flex-col justify-between transition-all cursor-pointer ${
                        graphicsSettings.preset === p.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200 ring-1 ring-amber-400/50'
                          : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <span className="text-xs font-bold leading-tight">{p.label}</span>
                      <span className="text-[10px] text-slate-400 mt-1">{p.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Individual Effect Toggles */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Efeitos Individuais (Salvos no Navegador)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      key: 'planarReflection' as const,
                      label: 'Reflexo Planar (Rio)',
                      desc: 'Espelho real no Rio Azul e ponte',
                    },
                    {
                      key: 'volumetricLight' as const,
                      label: 'Luz Volumétrica',
                      desc: 'Cones de luz em faróis e postes',
                    },
                    {
                      key: 'bloom' as const,
                      label: 'Bloom HDR',
                      desc: 'Brilho suave em faróis, placas e janelas',
                    },
                    {
                      key: 'motionBlur' as const,
                      label: 'Motion Blur',
                      desc: 'Desfoque radial periférico acima de 30 km/h',
                    },
                    {
                      key: 'shadows' as const,
                      label: 'Sombras Dinâmicas',
                      desc: 'PCFShadowMap seguindo o jogador',
                    },
                    {
                      key: 'gpuParticles' as const,
                      label: 'Partículas GPU',
                      desc: 'Fumaça, faíscas e poeira via Shader',
                    },
                  ].map((item) => {
                    const active = graphicsSettings[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => onUpdateGraphicsSettings?.({ [item.key]: !active })}
                        className={`p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-400/70 text-emerald-100'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{item.label}</div>
                          <div className="text-[10px] text-slate-400 leading-snug">{item.desc}</div>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 ${
                            active
                              ? 'bg-emerald-500/30 text-emerald-200'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          {active ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 text-[11px] text-slate-400 leading-relaxed flex items-start gap-2">
                <ChevronRight className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  PBR, mapas de normais, transparência alfa, verniz (clearcoat) e luz baseada em imagem (IBL) ficam ativos automaticamente no modo Cinema. No celular, use <strong className="text-slate-200">Automática</strong> ou <strong className="text-slate-200">Média</strong>.
                </span>
              </div>
            </div>
          )}

          {/* TAB 3: AUDIO & CONTROLS */}
          {activeTab === 'audio' && (
            <div className="space-y-4">
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Sons do Jogo & Rádio Brasileira
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                      !muted
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-red-500/20 border-red-400 text-red-300'
                    }`}
                  >
                    {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    <span>{muted ? 'Áudio Mudo' : 'Efeitos Sonoros Ativos'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleMusic}
                    className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                      musicEnabled
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <Music className="w-4 h-4" />
                    <span>{musicEnabled ? 'Rádio Ligada' : 'Rádio Desligada'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleTouchControls}
                    className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                      showTouchControls
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    <Gamepad2 className="w-4 h-4" />
                    <span>{showTouchControls ? 'Controles Touch Ativos' : 'Touch Oculto'}</span>
                  </button>
                </div>
              </div>

              {/* Mobile and Keyboard Help */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 text-xs text-slate-300 space-y-2">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <Gamepad2 className="w-4 h-4 text-amber-400" />
                  <span>Como Girar a Câmera no Celular e PC</span>
                </div>
                <div className="space-y-1.5 text-slate-300 text-[11px] leading-relaxed">
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="font-bold text-amber-300">📱 No Celular: </span>
                    Arraste qualquer parte da metade direita da tela com o dedo para girar 360° suavemente (um anel luminoso indica seu toque). Ou use os botões rápidos no topo: <span className="font-mono font-bold text-amber-300">⟲</span> (gira 45° esq), <span className="font-mono font-bold text-amber-300">👁️ Trás</span> (olhar para trás), <span className="font-mono font-bold text-amber-300">⟳</span> (gira 45° dir), e <span className="font-mono font-bold text-amber-300">🎯 Cent</span> (centraliza).
                  </div>
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="font-bold text-amber-300">💻 No Computador: </span>
                    Clique e arraste com o mouse em qualquer direção ou use a tecla <span className="font-mono font-bold text-amber-300">C</span> para alternar modo de câmera e <span className="font-mono font-bold text-amber-300">R</span> para mudar a rádio.
                  </div>
                </div>
              </div>

              {/* Keyboard Shortcuts Reference */}
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3.5 text-xs text-slate-300 space-y-1.5">
                <div className="font-semibold text-white mb-1">Atalhos de Teclado</div>
                <div className="flex justify-between py-0.5 border-b border-slate-900">
                  <span className="text-slate-400">Dirigir / Andar</span>
                  <span className="font-mono-tabular text-amber-300">W A S D / Setas</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-900">
                  <span className="text-slate-400">Interagir / Montar / Entregar</span>
                  <span className="font-mono-tabular text-amber-300">E</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-900">
                  <span className="text-slate-400">Freio de Mão / Pular</span>
                  <span className="font-mono-tabular text-amber-300">Espaço</span>
                </div>
                <div className="flex justify-between py-0.5 border-b border-slate-900">
                  <span className="text-slate-400">Correr a Pé / Turbo Moto</span>
                  <span className="font-mono-tabular text-amber-300">Shift</span>
                </div>
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-400">Buzina / Câmera / Celular / Pausa</span>
                  <span className="font-mono-tabular text-amber-300">H / C / Tab / Esc</span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: ENVIRONMENT & CAREER */}
          {activeTab === 'environment' && (
            <div className="space-y-4">
              {/* Time of Day */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Horário do Dia (Iluminação Dinâmica)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => onSetTime(9)}
                    className="p-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-xs font-medium flex flex-col items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Sun className="w-5 h-5 text-amber-300" />
                    <span className="font-bold">09:00 Manhã</span>
                    <span className="text-[10px] text-slate-400">Sol Brilhante</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTime(14.5)}
                    className="p-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-xs font-medium flex flex-col items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Sun className="w-5 h-5 text-amber-400" />
                    <span className="font-bold">14:30 Tarde</span>
                    <span className="text-[10px] text-slate-400">Pico Urbano</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTime(18.2)}
                    className="p-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-xs font-medium flex flex-col items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Sunset className="w-5 h-5 text-orange-400" />
                    <span className="font-bold">18:15 Crepúsculo</span>
                    <span className="text-[10px] text-slate-400">Pôr do Sol</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTime(22.5)}
                    className="p-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-xs font-medium flex flex-col items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Moon className="w-5 h-5 text-sky-300" />
                    <span className="font-bold">22:30 Noite</span>
                    <span className="text-[10px] text-slate-400">Postes & Faróis</span>
                  </button>
                </div>
              </div>

              {/* Weather System */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Condições Climáticas
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['ensolarado', 'nublado', 'chuva'] as WeatherType[]).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => onSetWeather(w)}
                      className={`p-3 rounded-xl border text-xs font-bold capitalize flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        weather === w
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200 ring-1 ring-sky-400/50'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      {w === 'chuva' ? (
                        <CloudRain className="w-4 h-4 text-sky-400" />
                      ) : w === 'nublado' ? (
                        <Sunset className="w-4 h-4 text-slate-300" />
                      ) : (
                        <Sun className="w-4 h-4 text-amber-400" />
                      )}
                      <span>{w}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Antes / Depois: Clássico vs. Cinema */}
              {onToggleCinematicMode && (
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> Visual da Cidade (Antes / Depois)
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {cinematicMode
                        ? 'Depois (Cinema): Geração procedural, PBR, semáforos, emissivo, reflexos e color grading.'
                        : 'Antes (Clássico): Visual original da cidade sem os 6 recursos cinematográficos.'}
                    </div>
                  </div>
                  <div className="flex rounded-lg border border-slate-700 overflow-hidden shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (cinematicMode) onToggleCinematicMode();
                      }}
                      className={`px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                        !cinematicMode
                          ? 'bg-slate-200 text-slate-950'
                          : 'bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      Antes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!cinematicMode) onToggleCinematicMode();
                      }}
                      className={`px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                        cinematicMode
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      Depois
                    </button>
                  </div>
                </div>
              )}

              {/* Reset Career & App Install */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-white">Progresso da Carreira</div>
                  <div className="text-[11px] text-slate-400">
                    O jogo salva automaticamente suas moedas, botijões e veículos comprados.
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  {confirmReset ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onResetCareer();
                          setConfirmReset(false);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer"
                      >
                        Confirmar Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white text-xs cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className="px-3.5 py-2 rounded-xl bg-red-950/70 hover:bg-red-900/80 border border-red-800/70 text-red-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reiniciar Carreira</span>
                    </button>
                  )}

                  <PWAInstallButton compact />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800/80 bg-slate-950/60 flex items-center justify-between text-[11px] text-slate-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Motor 3D Ativo • {fpsEstimate} FPS</span>
          </div>

          <div className="flex items-center gap-3">
            <span>Pressione <span className="font-mono text-amber-300">Esc</span> para voltar</span>
            <button
              type="button"
              onClick={onResume}
              className="text-amber-400 hover:text-amber-300 font-bold underline cursor-pointer"
            >
              Voltar ao Jogo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
