import React, { useRef, useState, useEffect } from 'react';
import {
  ArrowDownCircle,
  ArrowUp,
  ArrowUpCircle,
  Camera,
  DoorOpen,
  Eye,
  Hand,
  OctagonAlert,
  Radio,
  RotateCcw,
  RotateCw,
  Target,
  Volume2,
  Zap,
} from 'lucide-react';
import { CameraMode, CameraSettings, InteractionPrompt } from '../types/game';

interface MobileControlsProps {
  inVehicle: boolean;
  cameraMode: CameraMode;
  cameraSettings?: CameraSettings;
  interactionPrompt: InteractionPrompt | null;
  onJoystick: (jx: number, jy: number) => void;
  onPedals: (throttle: boolean, brake: boolean, handbrake: boolean) => void;
  onSprint: (sprint: boolean) => void;
  onJump: () => void;
  onCycleCamera: () => void;
  onRotateCamera: (dx: number, dy: number) => void;
  onQuickRotate?: (rad: number) => void;
  onResetCamera?: () => void;
  onLookBehind?: () => void;
  onInteract: () => void;
  onToggleVehicle: () => void;
  onHorn: () => void;
  onCycleRadio: () => void;
}

export const MobileControls: React.FC<MobileControlsProps> = ({
  inVehicle,
  cameraMode,
  cameraSettings,
  interactionPrompt,
  onJoystick,
  onPedals,
  onSprint,
  onJump,
  onCycleCamera,
  onRotateCamera,
  onQuickRotate,
  onResetCamera,
  onLookBehind,
  onInteract,
  onToggleVehicle,
  onHorn,
  onCycleRadio,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const touchLookRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const holdRotateIntervalRef = useRef<number | null>(null);

  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [throttle, setThrottle] = useState(false);
  const [brake, setBrake] = useState(false);
  const [handbrake, setHandbrake] = useState(false);
  const [isSprinting, setIsSprinting] = useState(false);
  const [touchIndicator, setTouchIndicator] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    return () => {
      if (holdRotateIntervalRef.current) {
        window.clearInterval(holdRotateIntervalRef.current);
      }
    };
  }, []);

  const startHoldRotate = (rad: number) => {
    onQuickRotate?.(rad);
    if (holdRotateIntervalRef.current) window.clearInterval(holdRotateIntervalRef.current);
    holdRotateIntervalRef.current = window.setInterval(() => {
      onQuickRotate?.(rad * 0.35);
    }, 40);
  };

  const stopHoldRotate = () => {
    if (holdRotateIntervalRef.current) {
      window.clearInterval(holdRotateIntervalRef.current);
      holdRotateIntervalRef.current = null;
    }
  };

  const updateJoystickFromTouch = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnob({ x: dx, y: dy });
    onJoystick(dx / maxR, dy / maxR);
  };

  const resetJoystick = () => {
    setKnob({ x: 0, y: 0 });
    onJoystick(0, 0);
  };

  const handlePedalChange = (
    nextT: boolean,
    nextB: boolean,
    nextH: boolean,
  ) => {
    setThrottle(nextT);
    setBrake(nextB);
    setHandbrake(nextH);
    onPedals(nextT, nextB, nextH);
  };

  const handleSprintChange = (sprint: boolean) => {
    setIsSprinting(sprint);
    onSprint(sprint);
  };

  return (
    <>
      {/* GTA Mobile Touch Camera Orbit / Look Pad with glowing visual drag indicator */}
      <div
        className="pointer-events-auto fixed top-16 inset-x-0 bottom-0 z-10 touch-none select-none"
        onPointerDown={(e) => {
          if (e.clientY < 64) return;
          if ((e.target as HTMLElement).closest('button, [data-interactive="true"]')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          touchLookRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          setTouchIndicator({ x: e.clientX, y: e.clientY });
        }}
        onPointerMove={(e) => {
          if (!touchLookRef.current || touchLookRef.current.id !== e.pointerId) return;
          const dx = e.clientX - touchLookRef.current.x;
          const dy = e.clientY - touchLookRef.current.y;
          touchLookRef.current.x = e.clientX;
          touchLookRef.current.y = e.clientY;
          setTouchIndicator({ x: e.clientX, y: e.clientY });
          onRotateCamera(dx, dy);
        }}
        onPointerUp={(e) => {
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // ignore if capture was already released
          }
          if (touchLookRef.current?.id === e.pointerId) {
            touchLookRef.current = null;
            setTouchIndicator(null);
          }
        }}
        onPointerCancel={(e) => {
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          if (touchLookRef.current?.id === e.pointerId) {
            touchLookRef.current = null;
            setTouchIndicator(null);
          }
        }}
      >
        {touchIndicator && (
          <div
            className="pointer-events-none fixed w-12 h-12 -ml-6 -mt-6 rounded-full border-2 border-amber-400/90 bg-amber-400/20 shadow-[0_0_14px_rgba(251,191,36,0.6)]"
            style={{ left: touchIndicator.x, top: touchIndicator.y }}
          />
        )}
      </div>

      {/* Main Touch Controls Bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 pointer-events-none px-3 pb-3 sm:p-6 flex items-end justify-between gap-2">
        {/* Left Thumb Virtual Joystick */}
        <div
          ref={padRef}
          data-interactive="true"
          className="pointer-events-auto relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-slate-950/80 border-2 border-white/20 flex items-center justify-center touch-none shrink-0"
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            updateJoystickFromTouch(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (e.buttons > 0 || e.pointerType === 'touch') {
              updateJoystickFromTouch(e.clientX, e.clientY);
            }
          }}
          onPointerUp={(e) => {
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            resetJoystick();
          }}
          onPointerCancel={(e) => {
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            resetJoystick();
          }}
        >
          <div
            className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-amber-400/90 border-2 border-white shadow-md pointer-events-none"
            style={{
              transform: `translate(${knob.x}px, ${knob.y}px)`,
            }}
          />
        </div>

        {/* Right Action & Driving Cluster */}
        <div className="pointer-events-auto flex flex-col items-end gap-2 touch-none z-20">
          {/* Dedicated Camera Rotation Cluster (Girar Esquerda ⟲ / Olhar para Trás 👁️ / Girar Direita ⟳ / Centralizar 🎯) */}
          {(cameraSettings?.showTouchRotateButtons ?? true) && (
            <div className="flex items-center gap-1.5 bg-slate-950/85 backdrop-blur-md px-2 py-1 rounded-xl border border-white/15 shadow-xl">
              <button
                type="button"
                onPointerDown={() => startHoldRotate(0.55)}
                onPointerUp={stopHoldRotate}
                onPointerCancel={stopHoldRotate}
                aria-label="Girar Câmera para a Esquerda"
                title="Girar Esquerda (Toque ou Segure)"
                className="w-9 h-9 rounded-lg bg-slate-800/90 active:bg-amber-500 active:text-slate-950 border border-white/20 text-slate-200 flex items-center justify-center shadow transition-all active:scale-95"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onLookBehind}
                aria-label="Olhar para Trás (180°)"
                title="Olhar para Trás (180°)"
                className="h-9 px-2 rounded-lg bg-slate-800/90 active:bg-amber-500 active:text-slate-950 border border-white/20 text-slate-200 flex items-center gap-1 text-[11px] font-bold shadow transition-all active:scale-95"
              >
                <Eye className="w-3.5 h-3.5 text-amber-400" />
                <span>Trás</span>
              </button>

              <button
                type="button"
                onPointerDown={() => startHoldRotate(-0.55)}
                onPointerUp={stopHoldRotate}
                onPointerCancel={stopHoldRotate}
                aria-label="Girar Câmera para a Direita"
                title="Girar Direita (Toque ou Segure)"
                className="w-9 h-9 rounded-lg bg-slate-800/90 active:bg-amber-500 active:text-slate-950 border border-white/20 text-slate-200 flex items-center justify-center shadow transition-all active:scale-95"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onResetCamera}
                aria-label="Recentralizar Câmera"
                title="Recentralizar Câmera"
                className="w-9 h-9 rounded-lg bg-slate-800/90 active:bg-sky-500 active:text-slate-950 border border-white/20 text-sky-400 flex items-center justify-center shadow transition-all active:scale-95"
              >
                <Target className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Contextual Interact & Mount/Dismount Row */}
          <div className="flex items-center gap-2">
            {interactionPrompt && (
              <button
                type="button"
                onClick={onInteract}
                className="h-10 px-3 rounded-xl bg-amber-500 active:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-lg border border-amber-300"
              >
                <Hand className="w-4 h-4 shrink-0" />
                <span className="max-w-[165px] truncate">{interactionPrompt.label}</span>
              </button>
            )}

            {/* Quick 1P / 3P Camera Switch Button */}
            <button
              type="button"
              onClick={onCycleCamera}
              aria-label="Mudar Câmera (1P/3P)"
              title="Mudar Câmera (1P/3P)"
              className="h-10 px-2.5 rounded-xl bg-slate-900/90 active:bg-slate-800 border border-white/20 text-slate-100 text-[11px] font-bold flex items-center gap-1 shadow"
            >
              <Camera className="w-4 h-4 text-sky-400" />
              <span>{cameraMode === 'first_person' ? '1ª Pessoa' : '3ª Pessoa'}</span>
            </button>

            {inVehicle && (
              <>
                <button
                  type="button"
                  onClick={onCycleRadio}
                  aria-label="Trocar Estação de Rádio"
                  title="Trocar Estação de Rádio"
                  className="w-10 h-10 rounded-full bg-slate-900/90 active:bg-slate-800 border border-white/20 text-sky-400 flex items-center justify-center shadow"
                >
                  <Radio className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onHorn}
                  aria-label="Buzina"
                  className="w-10 h-10 rounded-full bg-slate-900/90 active:bg-slate-800 border border-white/20 text-amber-400 flex items-center justify-center shadow"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onToggleVehicle}
              aria-label="Entrar ou sair do veículo"
              className="h-10 px-3 rounded-xl bg-slate-900/90 active:bg-slate-800 border border-white/20 text-slate-100 text-xs font-semibold flex items-center gap-1.5 shadow"
            >
              <DoorOpen className="w-4 h-4 text-sky-400" />
              <span>{inVehicle ? 'Descer' : 'Subir'}</span>
            </button>
          </div>

          {/* ON-FOOT GTA ACTION BUTTONS (Sprint, Jump) */}
          {!inVehicle && (
            <div className="flex items-end gap-2.5 pt-1">
              {/* Jump Button */}
              <button
                type="button"
                onClick={onJump}
                aria-label="Pular"
                className="w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-slate-900/90 active:bg-sky-600 border-2 border-white/25 active:border-white text-sky-400 active:text-white flex flex-col items-center justify-center shadow-lg transition-transform active:scale-95"
              >
                <ArrowUp className="w-5 h-5" />
                <span className="text-[9px] font-extrabold tracking-wide">PULAR</span>
              </button>

              {/* Sprint Button (Hold to Run) */}
              <button
                type="button"
                aria-label="Correr"
                onPointerDown={() => handleSprintChange(true)}
                onPointerUp={() => handleSprintChange(false)}
                onPointerCancel={() => handleSprintChange(false)}
                className={`w-15 h-15 sm:w-16 sm:h-16 rounded-full border-2 flex flex-col items-center justify-center shadow-xl transition-all ${
                  isSprinting
                    ? 'bg-amber-500 border-white text-slate-950 scale-95 ring-4 ring-amber-400/40'
                    : 'bg-slate-900/90 border-amber-400/60 text-amber-400 active:bg-amber-500 active:text-slate-950'
                }`}
              >
                <Zap className="w-6 h-6 fill-current" />
                <span className="text-[10px] font-black tracking-wider">CORRER</span>
              </button>
            </div>
          )}

          {/* Driving Pedals (Accelerate, Brake, Handbrake) */}
          {inVehicle && (
            <div className="flex items-end gap-2">
              <button
                type="button"
                aria-label="Freio de mão"
                onPointerDown={() => handlePedalChange(throttle, brake, true)}
                onPointerUp={() => handlePedalChange(throttle, brake, false)}
                onPointerCancel={() => handlePedalChange(throttle, brake, false)}
                className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border-2 flex items-center justify-center shadow transition-transform ${
                  handbrake
                    ? 'bg-amber-500 border-white text-slate-950 scale-95'
                    : 'bg-slate-900/90 border-white/25 text-amber-400'
                }`}
              >
                <OctagonAlert className="w-5 h-5" />
              </button>

              <button
                type="button"
                aria-label="Frear ou Ré"
                onPointerDown={() => handlePedalChange(throttle, true, handbrake)}
                onPointerUp={() => handlePedalChange(throttle, false, handbrake)}
                onPointerCancel={() => handlePedalChange(throttle, false, handbrake)}
                className={`w-13 h-13 sm:w-15 sm:h-15 rounded-full border-2 flex flex-col items-center justify-center shadow transition-transform ${
                  brake
                    ? 'bg-red-600 border-white text-white scale-95'
                    : 'bg-slate-900/90 border-white/25 text-red-400'
                }`}
              >
                <ArrowDownCircle className="w-5 h-5" />
                <span className="text-[9px] font-bold">FREIO</span>
              </button>

              <button
                type="button"
                aria-label="Acelerar"
                onPointerDown={() => handlePedalChange(true, brake, handbrake)}
                onPointerUp={() => handlePedalChange(false, brake, handbrake)}
                onPointerCancel={() => handlePedalChange(false, brake, handbrake)}
                className={`w-16 h-16 sm:w-18 sm:h-18 rounded-full border-2 flex flex-col items-center justify-center shadow-lg transition-transform ${
                  throttle
                    ? 'bg-emerald-500 border-white text-slate-950 scale-95'
                    : 'bg-slate-900/90 border-emerald-400/60 text-emerald-400'
                }`}
              >
                <ArrowUpCircle className="w-6 h-6" />
                <span className="text-[9px] font-bold">ACEL</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
