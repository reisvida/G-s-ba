import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { MobileControls } from './components/MobileControls';
import { PauseModal } from './components/PauseModal';
import { LeaderboardModal } from './components/LeaderboardModal';
import { OfflineIndicator } from './components/PWAInstallModal';
import { SmartphoneOverlay } from './components/SmartphoneOverlay';
import { TitleScreen } from './components/TitleScreen';
import { MultiplayerModal } from './components/multiplayer/MultiplayerModal';
import { MultiplayerHud } from './components/multiplayer/MultiplayerHud';
import { GameEngine } from './game/GameEngine';
import { MultiplayerManager, MultiplayerManagerState } from './multiplayer/MultiplayerManager';
import { HudSnapshot, NotificationToast } from './types/game';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [hasSave, setHasSave] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [mpModalOpen, setMpModalOpen] = useState(false);
  const [mpManager, setMpManager] = useState<MultiplayerManager | null>(null);
  const [mpState, setMpState] = useState<MultiplayerManagerState | null>(null);
  const lastMpStatusRef = useRef<string | null>(null);
  const lastMpNoticeRef = useRef<string | null>(null);
  const openedInviteRef = useRef(false);
  const [toasts, setToasts] = useState<NotificationToast[]>([]);
  const [levelUpBanner, setLevelUpBanner] = useState<{
    level: number;
    title: string;
    perk: string;
  } | null>(null);

  const manualTouchOverrideRef = useRef(false);
  const isTouchOrCompact = () => {
    if (typeof window === 'undefined') return false;
    return (
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      Math.min(window.innerWidth, window.innerHeight) < 620
    );
  };

  const [showTouchControls, setShowTouchControls] = useState(isTouchOrCompact);
  const [cameraSensitivity, setCameraSensitivity] = useState(1.0);
  const [cinematicMode, setCinematicMode] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [assetLoadProgress, setAssetLoadProgress] = useState<number>(1);
  const [isPortraitMobile, setIsPortraitMobile] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerHeight > window.innerWidth && window.innerWidth < 640;
  });
  const [dismissRotateHint, setDismissRotateHint] = useState(false);

  const requestLandscapeMode = useCallback(async () => {
    try {
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement) {
        if (docEl.requestFullscreen) {
          await docEl.requestFullscreen();
        } else if (docEl.webkitRequestFullscreen) {
          await docEl.webkitRequestFullscreen();
        }
      }
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (orientation: 'landscape' | 'portrait') => Promise<void>;
      };
      if (orient?.lock) {
        await orient.lock('landscape');
      }
    } catch {
      // Orientation lock or fullscreen may be restricted by desktop/iframe policies
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await requestLandscapeMode();
      }
    } catch {
      // Ignore fullscreen toggle errors
    }
  }, [requestLandscapeMode]);

  useEffect(() => {
    const handleResize = () => {
      setIsPortraitMobile(
        window.innerHeight > window.innerWidth && window.innerWidth < 640,
      );
      if (manualTouchOverrideRef.current) return;
      setShowTouchControls(isTouchOrCompact());
    };
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const pushToast = useCallback((toast: Omit<NotificationToast, 'id'>) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new GameEngine(container, {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onToast: pushToast,
      onLevelUp: (level, title, perk) => {
        setLevelUpBanner({ level, title, perk });
      },
      onAssetProgress: (progress) => {
        setAssetLoadProgress(progress);
      },
    });

    engineRef.current = engine;
    setHasSave(engine.hasSavedGame());

    const mp = new MultiplayerManager();
    setMpManager(mp);
    engine.bindMultiplayerManager(mp);
    const unsubMp = mp.subscribe((st) => {
      setMpState(st);
      if (st.pendingInviteCode && !openedInviteRef.current) {
        openedInviteRef.current = true;
        setMpModalOpen(true);
      }
      const nextStatus = st.room?.status ?? null;
      if (
        (nextStatus === 'countdown' || nextStatus === 'playing') &&
        lastMpStatusRef.current !== nextStatus &&
        lastMpStatusRef.current !== 'playing'
      ) {
        setMpModalOpen(false);
        setPhoneOpen(false);
      }
      lastMpStatusRef.current = nextStatus;

      if (st.lastNotice && st.lastNotice !== lastMpNoticeRef.current) {
        lastMpNoticeRef.current = st.lastNotice;
        pushToast({
          title: 'Multiplayer',
          detail: st.lastNotice,
          tone: 'info',
        });
      }
    });

    const handleGlobalShortcut = (e: KeyboardEvent) => {
      if (e.code === 'Tab' || e.code === 'KeyP' || e.code === 'KeyM') {
        if (engineRef.current) {
          e.preventDefault();
          setPhoneOpen((prev) => !prev);
        }
      } else if (e.code === 'KeyL') {
        if (engineRef.current) {
          e.preventDefault();
          setLeaderboardOpen((prev) => !prev);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalShortcut);

    return () => {
      window.removeEventListener('keydown', handleGlobalShortcut);
      unsubMp();
      mp.dispose();
      setMpManager(null);
      engine.dispose();
      engineRef.current = null;
    };
  }, [pushToast]);

  const engine = engineRef.current;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950 select-none">
      {/* Isolated 3D WebGL Canvas Mount Container */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {/* Discreet async GLB asset preload indicator (auto-hides instantly on fallback/complete) */}
      {assetLoadProgress < 1 && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-3 py-1 rounded-lg bg-slate-950/90 border border-white/15 text-[11px] font-semibold text-slate-200 shadow-lg">
          Carregando modelos 3D... {Math.round(assetLoadProgress * 100)}%
        </div>
      )}

      {/* Title Screen Overlay */}
      {hud?.mode === 'TITLE_MENU' && (
        <TitleScreen
          hasSave={hasSave}
          pendingInviteCode={mpState?.pendingInviteCode}
          isRealOnline={mpState?.isRealOnline ?? false}
          onStart={() => {
            if (isTouchOrCompact()) {
              requestLandscapeMode();
            }
            engine?.setMode('PLAYING');
          }}
          onNewCareer={() => {
            if (isTouchOrCompact()) {
              requestLandscapeMode();
            }
            engine?.resetCareer();
            setHasSave(true);
          }}
          onOpenMultiplayer={() => setMpModalOpen(true)}
        />
      )}

      {/* Portrait Mobile Hint Banner */}
      {isPortraitMobile && !dismissRotateHint && hud?.mode === 'PLAYING' && (
        <div className="fixed top-20 inset-x-3 z-30 flex justify-center pointer-events-none">
          <div className="pointer-events-auto rounded-xl bg-slate-950/95 border border-amber-400/60 px-3.5 py-2 shadow-xl flex items-center gap-2.5 text-xs text-slate-100">
            <span>Gire o celular para o modo horizontal</span>
            <button
              type="button"
              onClick={requestLandscapeMode}
              className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-bold text-[11px] cursor-pointer"
            >
              Horizontal
            </button>
            <button
              type="button"
              onClick={() => setDismissRotateHint(true)}
              className="text-slate-400 hover:text-white px-1 cursor-pointer"
              aria-label="Fechar aviso"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Active Gameplay HUD */}
      {hud && hud.mode === 'PLAYING' && (
        <>
          <GameHud
            hud={hud}
            phoneOpen={phoneOpen}
            showTouchControls={showTouchControls}
            isFullscreen={isFullscreen}
            toasts={toasts}
            levelUpBanner={levelUpBanner}
            onTogglePhone={() => setPhoneOpen((v) => !v)}
            onCycleCamera={() => engine?.cycleCameraMode()}
            onToggleMute={() => engine?.toggleMute()}
            onToggleMusic={() => engine?.toggleMusic()}
            onCycleRadioStation={(dir) => engine?.cycleRadioStation(dir)}
            onSelectRadioStation={(id) => engine?.selectRadioStation(id)}
            onNextRadioContent={() => engine?.nextRadioContent()}
            onToggleFullscreen={toggleFullscreen}
            onPause={() => {
              setPhoneOpen(false);
              engine?.setMode('PAUSED');
            }}
            onInteract={() => engine?.triggerInteract()}
            onToggleVehicle={() => engine?.toggleVehicleMount()}
            onDismissLevelUp={() => setLevelUpBanner(null)}
            onOpenLeaderboard={() => setLeaderboardOpen(true)}
          />

          {showTouchControls && !phoneOpen && (
            <MobileControls
              inVehicle={hud.inVehicle}
              cameraMode={hud.cameraMode}
              cameraSettings={hud.cameraSettings}
              interactionPrompt={hud.interactionPrompt}
              onJoystick={(jx, jy) => engine?.setTouchJoystick(jx, jy)}
              onPedals={(t, b, h) => engine?.setTouchPedals(t, b, h)}
              onSprint={(s) => engine?.setTouchSprint(s)}
              onJump={() => engine?.triggerJump()}
              onCycleCamera={() => engine?.cycleCameraMode()}
              onRotateCamera={(dx, dy) => engine?.rotateCamera(dx, dy)}
              onQuickRotate={(rad) => engine?.quickRotateCamera(rad)}
              onResetCamera={() => engine?.resetCameraBehind()}
              onLookBehind={() => engine?.lookBehindCamera()}
              onInteract={() => engine?.triggerInteract()}
              onToggleVehicle={() => engine?.toggleVehicleMount()}
              onHorn={() => engine?.triggerHorn()}
              onCycleRadio={() => engine?.cycleRadioStation(1)}
            />
          )}

          {phoneOpen && engine && (
            <SmartphoneOverlay
              hud={hud}
              ownedIds={engine.getOwnedVehicleIds()}
              onClose={() => setPhoneOpen(false)}
              onAcceptOrder={(id) => {
                engine.acceptOrder(id);
                setPhoneOpen(false);
              }}
              onCancelOrder={() => engine.cancelActiveOrder()}
              onRefreshOrders={() => engine.refreshAvailableOrders()}
              onSetWaypoint={(x, z, label) => {
                engine.setCustomWaypoint(x, z, label);
                setPhoneOpen(false);
              }}
              onBuyStock={(qty) => engine.buyWholesaleStock(qty)}
              onUpgradeDepot={() => engine.upgradeDepot()}
              onHireEmployee={(id) => engine.hireEmployee(id)}
              onBuyBranch={(id) => engine.buyBranch(id)}
              onSelectOrBuyVehicle={(id) => engine.selectOrBuyVehicle(id)}
              onSellVehicle={(id) => engine.sellVehicle(id)}
              onCustomizeColor={(hex) => engine.customizeVehicleColor(hex)}
              onUpgradePart={(part) => engine.upgradeVehiclePart(part)}
              onRefuel={() => engine.refuelActiveVehicle(true)}
              onRepair={() => engine.repairActiveVehicle(true)}
              onOpenLeaderboard={() => {
                setPhoneOpen(false);
                setLeaderboardOpen(true);
              }}
              onClaimAchievement={(id) => engine.claimAchievementReward(id)}
              onOpenMultiplayer={() => {
                setPhoneOpen(false);
                setMpModalOpen(true);
              }}
            />
          )}

          {mpManager && mpState?.room && (
            <MultiplayerHud
              mpState={mpState}
              mpManager={mpManager}
              phoneOpen={phoneOpen}
              onHorn={() => engine?.triggerHorn()}
              onOpenLobbyModal={() => setMpModalOpen(true)}
              onExitToSolo={async () => {
                await mpManager.leaveRoom();
                engine?.exitMultiplayerToSolo();
                setMpModalOpen(false);
              }}
            />
          )}
        </>
      )}

      {/* Pause Modal */}
      {hud && hud.mode === 'PAUSED' && engine && (
        <PauseModal
          muted={hud.muted}
          musicEnabled={hud.musicEnabled}
          weather={hud.weather}
          showTouchControls={showTouchControls}
          sensitivity={cameraSensitivity}
          cameraMode={hud.cameraMode}
          cameraSettings={hud.cameraSettings}
          onResume={() => engine.setMode('PLAYING')}
          onToggleMute={() => engine.toggleMute()}
          onToggleMusic={() => engine.toggleMusic()}
          onToggleTouchControls={() => {
            manualTouchOverrideRef.current = true;
            setShowTouchControls((v) => !v);
          }}
          onSetSensitivity={(s) => {
            setCameraSensitivity(s);
            engine.setCameraSensitivity(s);
          }}
          onSetCameraMode={(mode) => engine.setCameraMode(mode)}
          onUpdateCameraSettings={(patch) => engine.updateCameraSettings(patch)}
          onResetCamera={() => engine.resetCameraBehind()}
          onSetTime={(h) => engine.setTimePreset(h)}
          onSetWeather={(w) => engine.setWeatherPreset(w)}
          cinematicMode={cinematicMode}
          onToggleCinematicMode={() => {
            const next = !cinematicMode;
            setCinematicMode(next);
            engine.setCinematicMode(next);
          }}
          graphicsSettings={hud.graphicsSettings}
          fpsEstimate={hud.fpsEstimate}
          onSetGraphicsPreset={(preset) => engine.setGraphicsPreset(preset)}
          onUpdateGraphicsSettings={(patch) => engine.updateGraphicsSettings(patch)}
          onResetCareer={() => {
            engine.resetCareer();
            setHasSave(true);
          }}
        />
      )}

      {/* Local Leaderboard & Route Personal Bests Modal */}
      {leaderboardOpen && hud && engine && (
        <LeaderboardModal
          leaderboard={hud.leaderboard}
          currentDistrict={hud.currentDistrictName}
          onClose={() => setLeaderboardOpen(false)}
          onFocusRoute={(r) => {
            engine.focusRoute(r);
            setLeaderboardOpen(false);
          }}
          onResetLeaderboard={() => {
            engine.resetLeaderboard();
          }}
        />
      )}

      {/* Multiplayer Lobby / Create / Join Modal */}
      {mpModalOpen && mpManager && mpState && (
        <MultiplayerModal
          mpState={mpState}
          mpManager={mpManager}
          inMatch={Boolean(
            mpState.room &&
              (mpState.room.status === 'countdown' ||
                mpState.room.status === 'playing' ||
                mpState.room.status === 'finished'),
          )}
          onClose={() => {
            if (mpState.pendingInviteCode) {
              mpManager.clearPendingInviteCode();
            }
            setMpModalOpen(false);
          }}
          onReturnToSolo={async () => {
            await mpManager.leaveRoom();
            engine?.exitMultiplayerToSolo();
            setMpModalOpen(false);
          }}
        />
      )}

      {/* Static Offline Status Toast */}
      <OfflineIndicator />
    </div>
  );
}
