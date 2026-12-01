import { useState } from 'react';
import { CloudRain, Compass, Mountain, Search, Wind } from 'lucide-react';
import {
  ComputedRoute,
  PoiCategory,
  PoiPlace,
  WeatherData,
} from '../types/navigation';
import { calculateWindComponent } from '../utils/geoAndExport';

interface ElevationWeatherPanelProps {
  route: ComputedRoute | null;
  weather: WeatherData | null;
  weatherLoading: boolean;
  vehicleHeading: number;
  pois: PoiPlace[];
  poiLoading: boolean;
  onSearchPoi: (category: PoiCategory) => void;
  onSelectPoiAsDestination: (poi: PoiPlace) => void;
}

export function ElevationWeatherPanel({
  route,
  weather,
  weatherLoading,
  vehicleHeading,
  pois,
  poiLoading,
  onSearchPoi,
  onSelectPoiAsDestination,
}: ElevationWeatherPanelProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [activePoiCat, setActivePoiCat] = useState<PoiCategory | null>(null);

  const samples = route?.elevationProfile || [];
  const windImpact = weather
    ? calculateWindComponent(vehicleHeading, weather.windDirectionDeg, weather.windSpeedMs)
    : null;

  const width = 340;
  const height = 115;
  const padX = 8;
  const padY = 12;

  let pathD = '';
  let areaD = '';
  const minEle = route ? route.minElevationM - 5 : 0;
  const maxEle = route ? Math.max(route.maxElevationM + 5, minEle + 10) : 100;
  const maxDist = samples.length > 0 ? Math.max(samples[samples.length - 1].distanceKm, 0.1) : 1;

  const points = samples.map((s) => {
    const x = padX + (s.distanceKm / maxDist) * (width - padX * 2);
    const y =
      height -
      padY -
      ((s.elevationM - minEle) / (maxEle - minEle)) * (height - padY * 2);
    return { x, y, sample: s };
  });

  if (points.length > 1) {
    pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    areaD = `${pathD} L ${points[points.length - 1].x.toFixed(1)} ${height - padY} L ${points[0].x.toFixed(1)} ${height - padY} Z`;
  }

  const hovered = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;

  const handlePoiClick = (cat: PoiCategory) => {
    setActivePoiCat(cat);
    onSearchPoi(cat);
  };

  return (
    <div className="space-y-5">
      {/* Elevation Section */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <Mountain className="w-4 h-4 text-cyan-500" />
            <span>Профиль высот и уклон</span>
          </div>
          {route && (
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {route.minElevationM}–{route.maxElevationM} м
            </span>
          )}
        </div>

        {samples.length > 1 ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2.5">
            <div className="relative">
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-28 cursor-crosshair overflow-visible"
                onMouseLeave={() => setHoverIdx(null)}
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const relX = ((e.clientX - rect.left) / rect.width) * width;
                  let closest = 0;
                  let bestDiff = Infinity;
                  points.forEach((p, idx) => {
                    const diff = Math.abs(p.x - relX);
                    if (diff < bestDiff) {
                      bestDiff = diff;
                      closest = idx;
                    }
                  });
                  setHoverIdx(closest);
                }}
              >
                <defs>
                  <linearGradient id="eleFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#06B6D4" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <path d={areaD} fill="url(#eleFill)" />
                <path d={pathD} fill="none" stroke="#06B6D4" strokeWidth="2" />

                {hovered && (
                  <g>
                    <line
                      x1={hovered.x}
                      y1={padY}
                      x2={hovered.x}
                      y2={height - padY}
                      stroke="#94A3B8"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                    <circle
                      cx={hovered.x}
                      cy={hovered.y}
                      r={4}
                      fill="#06B6D4"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                  </g>
                )}
              </svg>

              {hovered && (
                <div className="mt-1 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  <span>{hovered.sample.distanceKm.toFixed(1)} км</span>
                  <span>{Math.round(hovered.sample.elevationM)} м</span>
                  <span
                    className={
                      Math.abs(hovered.sample.slopePercent) > 6
                        ? 'text-amber-500 font-semibold'
                        : 'text-cyan-500'
                    }
                  >
                    уклон {hovered.sample.slopePercent > 0 ? '+' : ''}
                    {hovered.sample.slopePercent.toFixed(1)}%
                  </span>
                </div>
              )}
            </div>

            <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Набор</div>
                <div className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  +{route?.totalAscentM ?? 0} м
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Спуск</div>
                <div className="font-mono font-semibold tabular-nums text-cyan-600 dark:text-cyan-400">
                  -{route?.totalDescentM ?? 0} м
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Макс. уклон</div>
                <div className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  {route?.maxSlopePercent ?? 0}%
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 p-3 text-xs text-slate-500 dark:text-slate-400">
            Постройте маршрут, чтобы загрузить реальный профиль высот, уклоны и набор высоты через Open-Meteo.
          </div>
        )}
      </div>

      {/* Weather & Wind Compass */}
      <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <Wind className="w-4 h-4 text-cyan-500" />
            <span>Ветер и погода по курсу</span>
          </div>
          {weatherLoading && <span className="text-[11px] text-slate-400">Обновление...</span>}
        </div>

        {weather && windImpact ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 flex items-center gap-3.5">
            {/* Wind Vector Compass */}
            <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 64 64" className="w-16 h-16">
                <circle
                  cx="32"
                  cy="32"
                  r="28"
                  fill="none"
                  stroke="currentColor"
                  className="text-slate-300 dark:text-slate-700"
                  strokeWidth="1.2"
                />
                <text x="32" y="10" textAnchor="middle" className="fill-slate-400 text-[7px] font-mono">
                  N
                </text>
                {/* Vehicle heading */}
                <g transform={`rotate(${vehicleHeading} 32 32)`}>
                  <polygon points="32,12 36,24 32,21 28,24" fill="#06B6D4" />
                </g>
                {/* Wind arrow pointing INTO direction wind travels */}
                <g transform={`rotate(${(weather.windDirectionDeg + 180) % 360} 32 32)`}>
                  <line x1="32" y1="50" x2="32" y2="16" stroke="#F59E0B" strokeWidth="2" />
                  <polygon points="32,14 35,21 29,21" fill="#F59E0B" />
                </g>
              </svg>
            </div>

            <div className="flex-1 min-w-0 space-y-1 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {weather.weatherLabel}
                </span>
                <span className="font-mono font-bold tabular-nums text-base text-slate-900 dark:text-slate-100">
                  {weather.temperatureC > 0 ? `+${weather.temperatureC.toFixed(0)}` : weather.temperatureC.toFixed(0)}°C
                </span>
              </div>

              <div
                className={`font-mono text-[11px] font-medium ${
                  windImpact.impactTone === 'good'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : windImpact.impactTone === 'warn'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-cyan-600 dark:text-cyan-400'
                }`}
              >
                {windImpact.label}
              </div>

              <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Compass className="w-3 h-3" />
                  {weather.windSpeedMs.toFixed(1)} м/с
                </span>
                <span className="inline-flex items-center gap-1">
                  <CloudRain className="w-3 h-3" />
                  {(weather.visibilityM / 1000).toFixed(0)} км вид.
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 p-3 text-xs text-slate-500">
            Данные о ветре и погоде загружаются...
          </div>
        )}
      </div>

      {/* OSM POI Finder */}
      <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <Search className="w-4 h-4 text-cyan-500" />
            <span>Точки по пути (OpenStreetMap)</span>
          </div>
          {poiLoading && <span className="text-[11px] text-slate-400">Поиск...</span>}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {(
            [
              { id: 'fuel', label: 'АЗС' },
              { id: 'cafe', label: 'Кафе' },
              { id: 'bike_water', label: 'Вода/Вело' },
              { id: 'viewpoint', label: 'Видовые' },
            ] as Array<{ id: PoiCategory; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handlePoiClick(item.id)}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                activePoiCat === item.id
                  ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {pois.length > 0 && (
          <div className="max-h-40 overflow-y-auto cockpit-scroll divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
            {pois.map((poi) => (
              <div
                key={poi.id}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-100 dark:hover:bg-slate-900/80"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                    {poi.name}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {poi.distanceM ?? 0} м
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectPoiAsDestination(poi)}
                  className="shrink-0 px-2.5 py-1 rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500 hover:text-slate-950 font-medium text-[11px] transition-colors whitespace-nowrap"
                >
                  Маршрут
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
