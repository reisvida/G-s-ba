import React, { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        className={`inline-flex items-center gap-2 rounded-lg border border-sky-400/50 bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          compact
            ? 'px-3 py-2 text-xs'
            : 'px-4 py-2.5 sm:px-5 sm:py-3.5 text-xs sm:text-sm'
        }`}
      >
        <Download className="w-4 h-4 text-sky-300 shrink-0" />
        <span>Instalar no Celular</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4">
          <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-700 p-5 shadow-2xl text-slate-100 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5 text-sky-300" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-bold text-white leading-tight">
                    Instalar como Aplicativo Nativo
                  </h3>
                  <p className="text-xs text-slate-400">
                    Jogue em tela cheia horizontal e offline no celular
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Fechar instruções"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3.5 text-xs text-slate-200 space-y-2">
                <div className="font-bold text-sky-300 flex items-center gap-1.5">
                  <Share className="w-3.5 h-3.5" />
                  <span>No iPhone ou iPad (Safari):</span>
                </div>
                <p>1. Toque no botão <strong>Compartilhar</strong> na barra do Safari.</p>
                <p>2. Role para baixo e toque em <strong>Adicionar à Tela de Início</strong>.</p>
                <p>3. Confirme em <strong>Adicionar</strong> para abrir como app nativo.</p>
              </div>
            ) : (
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3.5 text-xs text-slate-200 space-y-2">
                <div className="font-bold text-sky-300">No Android (Chrome / Edge):</div>
                <p>1. Toque no menu <strong>⋮</strong> (três pontos) no canto do navegador.</p>
                <p>2. Selecione <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.</p>
                <p>3. O ícone <strong>Gás Delivery</strong> será criado na tela inicial em modo tela cheia.</p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-3 left-3 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Modo Offline · Progresso salvo localmente</span>
    </div>
  );
};
