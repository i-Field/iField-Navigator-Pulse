import { PotholeEvent, RouteStep, TelemetrySample } from '../types/navigation';

export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function computeBearing(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): number {
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLon = ((to.lng - from.lng) * Math.PI) / 180;

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

export function moveLatLngByBearing(
  origin: { lat: number; lng: number },
  distanceM: number,
  bearingDeg: number
): { lat: number; lng: number } {
  const R = 6371000;
  const angularDist = distanceM / R;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (origin.lat * Math.PI) / 180;
  const lon1 = (origin.lng * Math.PI) / 180;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angularDist) +
      Math.cos(lat1) * Math.sin(angularDist) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angularDist) * Math.cos(lat1),
      Math.cos(angularDist) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: (lat2 * 180) / Math.PI,
    lng: (((lon2 * 180) / Math.PI + 540) % 360) - 180,
  };
}

export function degToMils(deg: number): string {
  // 60-00 Soviet/Russian tactical mils system (360° = 6000 тысячных)
  const norm = ((deg % 360) + 360) % 360;
  const mils = Math.round((norm / 360) * 6000) % 6000;
  const major = String(Math.floor(mils / 100)).padStart(2, '0');
  const minor = String(mils % 100).padStart(2, '0');
  return `${major}-${minor}`;
}

export function formatCoordDms(val: number, isLat: boolean): string {
  const dir = isLat ? (val >= 0 ? 'N' : 'S') : val >= 0 ? 'E' : 'W';
  const abs = Math.abs(val);
  const d = Math.floor(abs);
  const mFloat = (abs - d) * 60;
  const m = Math.floor(mFloat);
  const s = ((mFloat - m) * 60).toFixed(1);
  return `${d}°${String(m).padStart(2, '0')}'${s.padStart(4, '0')}"${dir}`;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 м';
  if (meters < 1000) {
    return `${Math.round(meters / 10) * 10} м`;
  }
  return `${(meters / 1000).toFixed(1)} км`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0 мин';
  const totalMin = Math.round(seconds / 60);
  if (totalMin < 60) return `${totalMin} мин`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs} ч ${mins} мин` : `${hrs} ч`;
}

export function translateManeuver(type: string, modifier?: string, street?: string): string {
  const modMap: Record<string, string> = {
    'left': 'налево',
    'right': 'направо',
    'sharp left': 'резко налево',
    'sharp right': 'резко направо',
    'slight left': 'левее',
    'slight right': 'правее',
    'straight': 'прямо',
    'uturn': 'разворот',
  };

  const modText = modifier ? modMap[modifier] || '' : '';
  const roadSuffix = street && street.trim().length > 0 ? ` на ${street}` : '';

  switch (type) {
    case 'depart':
      return `Начните движение${modText ? ` ${modText}` : ''}${roadSuffix}`;
    case 'arrive':
      return 'Вы прибыли в пункт назначения';
    case 'turn':
      return `Поверните ${modText || 'в сторону'}${roadSuffix}`;
    case 'new name':
    case 'continue':
      return `Двигайтесь ${modText || 'прямо'}${roadSuffix}`;
    case 'merge':
      return `Перестройтесь ${modText}${roadSuffix}`;
    case 'on ramp':
    case 'off ramp':
      return `Съезд ${modText}${roadSuffix}`;
    case 'fork':
      return `На развилке держитесь ${modText || 'прямо'}${roadSuffix}`;
    case 'roundabout':
    case 'rotary':
      return `На кольце поверните ${modText || 'правее'}${roadSuffix}`;
    case 'end of road':
      return `В конце дороги поверните ${modText}${roadSuffix}`;
    default:
      return `${modText ? `Держитесь ${modText}` : 'Продолжайте движение'}${roadSuffix}`;
  }
}

export function getManeuverSymbol(step: RouteStep | null): 'straight' | 'left' | 'right' | 'uturn' | 'roundabout' | 'arrive' {
  if (!step) return 'straight';
  if (step.maneuverType === 'arrive') return 'arrive';
  if (step.maneuverType === 'roundabout' || step.maneuverType === 'rotary') return 'roundabout';
  const mod = step.maneuverModifier || '';
  if (mod === 'uturn') return 'uturn';
  if (mod.includes('left')) return 'left';
  if (mod.includes('right')) return 'right';
  return 'straight';
}

export function calculateWindComponent(
  routeBearingDeg: number,
  windFromDeg: number,
  windSpeedMs: number
): {
  headwindMs: number;
  crosswindMs: number;
  label: string;
  impactTone: 'good' | 'neutral' | 'warn';
} {
  // windFromDeg is meteorological direction FROM which wind blows.
  // Relative angle: 0 deg means wind blowing straight into the vehicle nose (headwind).
  const relRad = ((windFromDeg - routeBearingDeg) * Math.PI) / 180;
  const headwindMs = Math.cos(relRad) * windSpeedMs;
  const crosswindMs = Math.sin(relRad) * windSpeedMs;

  if (Math.abs(headwindMs) < 1.2 && Math.abs(crosswindMs) < 2.0) {
    return { headwindMs, crosswindMs, label: 'Штиль / слабый ветер', impactTone: 'good' };
  }
  if (headwindMs > 1.5) {
    return {
      headwindMs,
      crosswindMs,
      label: `Встречный ${headwindMs.toFixed(1)} м/с`,
      impactTone: headwindMs > 5 ? 'warn' : 'neutral',
    };
  }
  if (headwindMs < -1.5) {
    return {
      headwindMs,
      crosswindMs,
      label: `Попутный ${Math.abs(headwindMs).toFixed(1)} м/с`,
      impactTone: 'good',
    };
  }
  const side = crosswindMs > 0 ? 'справа' : 'слева';
  return {
    headwindMs,
    crosswindMs,
    label: `Боковой ${side} ${Math.abs(crosswindMs).toFixed(1)} м/с`,
    impactTone: Math.abs(crosswindMs) > 6 ? 'warn' : 'neutral',
  };
}

export function decodeWeatherCode(code: number): string {
  if (code === 0) return 'Ясно';
  if (code <= 3) return 'Переменная облачность';
  if (code === 45 || code === 48) return 'Туман';
  if (code >= 51 && code <= 57) return 'Морось';
  if (code >= 61 && code <= 67) return 'Дождь';
  if (code >= 71 && code <= 77) return 'Снег';
  if (code >= 80 && code <= 82) return 'Ливень';
  if (code >= 95) return 'Гроза';
  return 'Облачно';
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportTelemetryCsv(samples: TelemetrySample[], potholes: PotholeEvent[]): void {
  const header =
    'timestamp_iso,lat,lng,speed_kmh,altitude_m,heading_deg,lat_g,lon_g,vert_delta_ms2,roughness_idx,pitch_deg,roll_deg,potholes_total';
  const rows = samples.map((s) =>
    [
      new Date(s.timestamp).toISOString(),
      s.lat.toFixed(6),
      s.lng.toFixed(6),
      s.speedKmh.toFixed(2),
      s.altitudeM.toFixed(1),
      s.headingDeg.toFixed(1),
      s.gx.toFixed(3),
      s.gy.toFixed(3),
      s.gz.toFixed(3),
      s.roughness.toFixed(1),
      s.pitchDeg.toFixed(1),
      s.rollDeg.toFixed(1),
      potholes.length,
    ].join(',')
  );
  const csv = [header, ...rows].join('\n');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  triggerDownload(csv, `ifield-pulse-telemetry-${stamp}.csv`, 'text/csv;charset=utf-8;');
}

export function exportTrackGpx(samples: TelemetrySample[], routeName: string): void {
  const trkpts = samples
    .map(
      (s) =>
        `      <trkpt lat="${s.lat.toFixed(6)}" lon="${s.lng.toFixed(6)}">\n        <ele>${s.altitudeM.toFixed(1)}</ele>\n        <time>${new Date(s.timestamp).toISOString()}</time>\n      </trkpt>`
    )
    .join('\n');

  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="iField Navigator Pulse" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${routeName.replace(/[<>&]/g, '')}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>`;

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  triggerDownload(gpx, `ifield-pulse-track-${stamp}.gpx`, 'application/gpx+xml;charset=utf-8;');
}
