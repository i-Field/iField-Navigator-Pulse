import { Activity, AlertTriangle, Download, Gauge, RotateCcw } from 'lucide-react';
import {
  AccelTimerState,
  PotholeEvent,
  TelemetrySample,
} from '../types/navigation';

interface TelemetryChartsProps {
  samples: TelemetrySample[];
  potholes: PotholeEvent[];
  accelTimer: AccelTimerState;
  potholeThreshold: number;
  onChangeThreshold: (val: number) => void;
  onManualPothole: () => void;
  onArmAccelTimer: () => void;
  onExportCsv: () => void;
  onExportGpx: () => void;
}

export function TelemetryCharts({
  samples,
  potholes,
  accelTimer,
  potholeThreshold,
  onChangeThreshold,
  onManualPothole,
  onArmAccelTimer,
  onExportCsv,
  onExportGpx,
}: TelemetryChartsProps) {
  const recent = samples.slice(-70);
  const latest = recent[recent.length - 1];

  // SVG oscilloscope geometry
  const width = 340;
  const height = 104;
  const padX = 4;
  const padY = 8;

  const maxSpeed = Math.max(80, ...recent.map((s) => s.speedKmh));
  const maxVib = Math.max(12, potholeThreshold + 3, ...recent.map((s) => Math.abs(s.gz)));

  const buildPolyline = (getter: (s: TelemetrySample) => number, maxVal: number) => {
    if (recent.length < 2) return '';
    return recent
      .map((s, idx) => {
        const x = padX + (idx / (recent.length - 1)) * (width - padX * 2);
        const norm = Math.min(1, Math.max(0, getter(s) / maxVal));
        const y = height - padY - norm * (height - padY * 2);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const speedPath = buildPolyline((s) => s.speedKmh, maxSpeed);
  const vibPath = buildPolyline((s) => Math.abs(s.gz), maxVib);
  const thresholdY =
    height - padY - Math.min(1, potholeThreshold / maxVib) * (height - padY * 2);

  return (
    <div className="space-y-4">
      {/* 0-60 / 0-100 Drag Timer */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <Gauge className="w-4 h-4 text-cyan-500" />
            <span>Таймер разгона</span>
          </div>
          <button
            type="button"
            onClick={onArmAccelTimer}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-cyan-500 hover:text-slate-950 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{accelTimer.status === 'armed' ? 'Ожидание старта' : 'Сброс / Старт'}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">0–60 км/ч</div>
            <div className="font-mono font-bold tabular-nums text-base text-slate-900 dark:text-slate-100">
              {accelTimer.time0to60 !== null ? `${accelTimer.time0to60.toFixed(2)} с` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">0–100 км/ч</div>
            <div className="font-mono font-bold tabular-nums text-base text-slate-900 dark:text-slate-100">
              {accelTimer.time0to100 !== null ? `${accelTimer.time0to100.toFixed(2)} с` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Макс. скор.</div>
            <div className="font-mono font-bold tabular-nums text-base text-cyan-600 dark:text-cyan-400">
              {Math.round(accelTimer.maxSpeedKmh)} км/ч
            </div>
          </div>
        </div>
      </div>

      {/* Live Speed & Vibration Oscilloscope */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
            <Activity className="w-4 h-4 text-cyan-500" />
            <span>Скорость и тряска дороги</span>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
            <span className="text-cyan-500">Скорость</span>
            <span className="text-amber-500">Вибрация</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-24">
            {/* Pothole threshold line */}
            <line
              x1={padX}
              y1={thresholdY}
              x2={width - padX}
              y2={thresholdY}
              stroke="#EF4444"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.7"
            />
            {speedPath && (
              <path d={speedPath} fill="none" stroke="#06B6D4" strokeWidth="2" />
            )}
            {vibPath && (
              <path d={vibPath} fill="none" stroke="#F59E0B" strokeWidth="1.6" />
            )}
          </svg>

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 px-1 pt-1 border-t border-slate-200 dark:border-slate-800">
            <span>Индекс неровности: {latest ? Math.round(latest.roughness) : 0}/100</span>
            <span>Импульс Z: {latest ? Math.abs(latest.gz).toFixed(1) : '0.0'} м/с²</span>
          </div>
        </div>
      </div>

      {/* Pothole Detector Controls & Feed */}
      <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            <span>Детектор ям ({potholes.length})</span>
          </div>
          <button
            type="button"
            onClick={onManualPothole}
            className="min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500 hover:text-slate-950 transition-colors whitespace-nowrap"
          >
            Отметить яму
          </button>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Порог срабатывания акселерометра</span>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {potholeThreshold.toFixed(1)} м/с²
            </span>
          </div>
          <input
            type="range"
            min={3.0}
            max={12.0}
            step={0.5}
            value={potholeThreshold}
            onChange={(e) => onChangeThreshold(parseFloat(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
        </div>

        {potholes.length > 0 && (
          <div className="max-h-28 overflow-y-auto cockpit-scroll divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
            {[...potholes].reverse().slice(0, 8).map((p) => (
              <div key={p.id} className="flex items-center justify-between px-2.5 py-1.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`font-medium ${
                      p.severity === 'severe' ? 'text-rose-500' : 'text-amber-500'
                    }`}
                  >
                    {p.severity === 'severe' ? 'Сильный удар' : 'Кочка / яма'}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {p.peakDeltaMs2.toFixed(1)} м/с²
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {Math.round(p.speedKmh)} км/ч
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Export Controls */}
      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={onExportCsv}
          disabled={samples.length === 0}
          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-cyan-500 disabled:opacity-40 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Экспорт CSV</span>
        </button>
        <button
          type="button"
          onClick={onExportGpx}
          disabled={samples.length === 0}
          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-cyan-500 disabled:opacity-40 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Экспорт GPX</span>
        </button>
      </div>
    </div>
  );
}
