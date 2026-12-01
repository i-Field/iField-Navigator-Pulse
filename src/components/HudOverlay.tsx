import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  FlipVertical2,
  Flag,
  RotateCcw,
  X,
} from 'lucide-react';
import { PotholeEvent, RouteStep } from '../types/navigation';
import { degToMils, formatDistance, getManeuverSymbol } from '../utils/geoAndExport';

interface HudOverlayProps {
  speedKmh: number;
  headingDeg: number;
  gx: number;
  gy: number;
  slopePercent: number;
  nextStep: RouteStep | null;
  distanceToStepM: number | null;
  remainingDistanceM: number | null;
  recentPothole: PotholeEvent | null;
  onClose: () => void;
}

export function HudOverlay({
  speedKmh,
  headingDeg,
  gx,
  gy,
  slopePercent,
  nextStep,
  distanceToStepM,
  remainingDistanceM,
  recentPothole,
  onClose,
}: HudOverlayProps) {
  const [mirrored, setMirrored] = useState(false);

  const symbol = getManeuverSymbol(nextStep);
  const totalG = Math.sqrt(gx * gx + gy * gy);

  const renderTurnIcon = () => {
    const cls = 'w-14 h-14 sm:w-20 sm:h-20 text-emerald-400';
    switch (symbol) {
      case 'left':
        return <ArrowLeft className={cls} />;
      case 'right':
        return <ArrowRight className={cls} />;
      case 'uturn':
        return <RotateCcw className={cls} />;
      case 'arrive':
        return <Flag className="w-14 h-14 sm:w-20 sm:h-20 text-emerald-400" />;
      default:
        return <ArrowUp className={cls} />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#040705] text-white flex flex-col justify-between p-4 sm:p-8 select-none">
      {/* Top Controls (Never mirrored so user can always tap) */}
      <div className="flex items-center justify-between gap-4 z-10">
        <button
          type="button"
          onClick={() => setMirrored((m) => !m)}
          className={`min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium border transition-colors ${
            mirrored
              ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
              : 'bg-[#0B110D] text-slate-200 border-emerald-900/60 hover:border-emerald-500'
          }`}
        >
          <FlipVertical2 className="w-4 h-4" />
          <span>{mirrored ? 'Зеркало для лобового: Вкл' : 'Отразить на лобовое стекло'}</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#0B110D] text-slate-200 border border-emerald-900/60 hover:border-emerald-500 transition-colors"
        >
          <X className="w-4 h-4" />
          <span>Выйти из HUD</span>
        </button>
      </div>

      {/* Main Projection Area */}
      <div
        className={`flex-1 flex flex-col items-center justify-center gap-8 transition-transform duration-200 ${
          mirrored ? 'hud-mirror-vertical' : ''
        }`}
      >
        {recentPothole && (
          <div className="px-5 py-2 rounded-lg border border-amber-400 bg-amber-500/20 text-amber-300 text-sm font-semibold">
            Внимание: неровность ({recentPothole.peakDeltaMs2.toFixed(1)} м/с²)
          </div>
        )}

        <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
          {/* Speedometer & Azimuth */}
          <div className="flex flex-col items-center md:items-start">
            <div className="text-xs font-mono tracking-wider text-emerald-400/80 uppercase">
              Азимут {String(Math.round(headingDeg)).padStart(3, '0')}° · {degToMils(headingDeg)} д.у.
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-8xl sm:text-9xl font-mono font-bold tabular-nums tracking-tight text-emerald-400">
                {Math.round(speedKmh)}
              </span>
              <span className="text-xl font-mono text-slate-400">км/ч</span>
            </div>

            <div className="mt-4 flex items-center gap-6 text-sm font-mono tabular-nums text-slate-300">
              <span>Перегрузка: {totalG.toFixed(2)} G</span>
              <span>Уклон: {slopePercent > 0 ? `+${slopePercent.toFixed(1)}` : slopePercent.toFixed(1)}%</span>
            </div>
          </div>

          {/* Next Maneuver */}
          <div className="flex flex-col items-center md:items-end text-center md:text-right border-t md:border-t-0 md:border-l border-slate-800 pt-6 md:pt-0 md:pl-8">
            {nextStep ? (
              <>
                <div className="flex items-center gap-4">
                  {renderTurnIcon()}
                  <div className="text-4xl sm:text-5xl font-mono font-bold tabular-nums text-white">
                    {distanceToStepM !== null ? formatDistance(distanceToStepM) : formatDistance(nextStep.distanceM)}
                  </div>
                </div>
                <div className="mt-3 text-lg sm:text-2xl font-semibold text-slate-100 max-w-md text-balance">
                  {nextStep.instruction}
                </div>
                {remainingDistanceM !== null && (
                  <div className="mt-2 text-xs font-mono tabular-nums text-slate-400">
                    До финиша: {formatDistance(remainingDistanceM)}
                  </div>
                )}
              </>
            ) : (
              <div className="text-slate-400 text-sm">
                Маршрут не выбран — активен режим свободного спидометра и детектора ям
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="text-center text-xs text-slate-500">
        Положите телефон экраном вверх под лобовое стекло и включите зеркальный режим для ночной проекции
      </div>
    </div>
  );
}
