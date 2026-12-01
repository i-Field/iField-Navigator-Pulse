interface GMeterGaugeProps {
  gx: number; // lateral G
  gy: number; // longitudinal G
  peakLatG: number;
  peakAccelG: number;
  peakBrakeG: number;
  pitchDeg: number;
  rollDeg: number;
  trail: Array<{ gx: number; gy: number }>;
}

export function GMeterGauge({
  gx,
  gy,
  peakLatG,
  peakAccelG,
  peakBrakeG,
  pitchDeg,
  rollDeg,
  trail,
}: GMeterGaugeProps) {
  const maxRangeG = 1.5;
  const cx = 100;
  const cy = 100;
  const radius = 82;

  const clampG = (val: number) => Math.max(-maxRangeG, Math.min(maxRangeG, val));
  const toSvg = (valX: number, valY: number) => ({
    x: cx + (clampG(valX) / maxRangeG) * radius,
    y: cy - (clampG(valY) / maxRangeG) * radius,
  });

  const currentPt = toSvg(gx, gy);
  const totalG = Math.sqrt(gx * gx + gy * gy);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
        {/* SVG G-Force Friction Circle */}
        <div className="flex flex-col items-center">
          <svg
            viewBox="0 0 200 200"
            className="w-44 h-44 select-none"
            role="img"
            aria-label="Диаграмма перегрузок G-meter"
          >
            {/* Rings: 0.5g, 1.0g, 1.5g */}
            {[0.5, 1.0, 1.5].map((ringG) => {
              const r = (ringG / maxRangeG) * radius;
              return (
                <g key={ringG}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={r}
                    fill="none"
                    stroke="currentColor"
                    className="text-slate-300 dark:text-slate-700"
                    strokeWidth={ringG === 1.0 ? 1.2 : 0.8}
                    strokeDasharray={ringG === 1.0 ? undefined : '3 3'}
                  />
                  <text
                    x={cx + 3}
                    y={cy - r + 10}
                    className="fill-slate-400 text-[8px] font-mono"
                  >
                    {ringG.toFixed(1)}g
                  </text>
                </g>
              );
            })}

            {/* Axes */}
            <line
              x1={cx - radius}
              y1={cy}
              x2={cx + radius}
              y2={cy}
              stroke="currentColor"
              className="text-slate-300 dark:text-slate-800"
              strokeWidth="1"
            />
            <line
              x1={cx}
              y1={cy - radius}
              x2={cx}
              y2={cy + radius}
              stroke="currentColor"
              className="text-slate-300 dark:text-slate-800"
              strokeWidth="1"
            />

            {/* Axis Labels */}
            <text x={cx} y={13} textAnchor="middle" className="fill-slate-400 text-[8px] font-mono">
              РАЗГОН
            </text>
            <text x={cx} y={194} textAnchor="middle" className="fill-slate-400 text-[8px] font-mono">
              ТОРМОЗ
            </text>

            {/* Trail */}
            {trail.map((pt, idx) => {
              const p = toSvg(pt.gx, pt.gy);
              const opacity = ((idx + 1) / trail.length) * 0.45;
              return (
                <circle
                  key={idx}
                  cx={p.x}
                  cy={p.y}
                  r={2.4}
                  fill="#06B6D4"
                  opacity={opacity}
                />
              );
            })}

            {/* Vector Line */}
            <line
              x1={cx}
              y1={cy}
              x2={currentPt.x}
              y2={currentPt.y}
              stroke={totalG > 0.7 ? '#F59E0B' : '#06B6D4'}
              strokeWidth="2"
            />

            {/* Current G Puck */}
            <circle
              cx={currentPt.x}
              cy={currentPt.y}
              r={6.5}
              fill={totalG > 0.7 ? '#F59E0B' : '#06B6D4'}
              stroke="#FFFFFF"
              strokeWidth="1.5"
            />
          </svg>
        </div>

        {/* Numeric Readouts & Pitch/Roll Horizon */}
        <div className="space-y-3">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Суммарная перегрузка
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {totalG.toFixed(2)}
              </span>
              <span className="text-xs font-mono text-slate-400">G</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Боковая пик</div>
              <div className="font-mono font-semibold tabular-nums text-cyan-600 dark:text-cyan-400">
                {peakLatG.toFixed(2)} G
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Разгон / Тормоз</div>
              <div className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                {peakAccelG.toFixed(2)} / {peakBrakeG.toFixed(2)}
              </div>
            </div>
          </div>

          {/* Roll / Pitch Inclinometer */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-500 dark:text-slate-400">Крен / Тангаж</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {rollDeg.toFixed(0)}° / {pitchDeg.toFixed(0)}°
              </span>
            </div>
            <div className="relative h-7 rounded bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden flex items-center justify-center">
              <div
                className="w-3/4 h-0.5 bg-cyan-500 transition-transform duration-150"
                style={{
                  transform: `rotate(${Math.max(-45, Math.min(45, rollDeg))}deg) translateY(${Math.max(
                    -8,
                    Math.min(8, pitchDeg * 0.4)
                  )}px)`,
                }}
              />
              <div className="absolute w-1.5 h-1.5 rounded-full bg-amber-500" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
