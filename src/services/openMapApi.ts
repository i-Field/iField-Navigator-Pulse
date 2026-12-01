import {
  ComputedRoute,
  ElevationSample,
  LatLng,
  PlacePoint,
  PoiCategory,
  PoiPlace,
  RoadCamera,
  RouteStep,
  TravelMode,
  WeatherData,
} from '../types/navigation';
import { decodeWeatherCode, haversineMeters, translateManeuver } from '../utils/geoAndExport';

export async function searchPlaces(
  query: string,
  signal?: AbortSignal
): Promise<PlacePoint[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
    trimmed
  )}&limit=6&accept-language=ru&addressdetails=1`;

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) throw new Error('Не удалось выполнить поиск адреса');

  const data = (await res.json()) as Array<{
    lat: string;
    lon: string;
    display_name: string;
    name?: string;
  }>;

  return data.map((item) => {
    const parts = item.display_name.split(',').map((p) => p.trim());
    const primary = item.name && item.name.length > 0 ? item.name : parts[0];
    const subtitle = parts.slice(1, 4).join(', ');
    return {
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
      name: primary,
      subtitle,
    };
  });
}

export async function reverseGeocode(lat: number, lng: number): Promise<PlacePoint> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&accept-language=ru`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('Reverse geocode error');
    const data = (await res.json()) as {
      display_name?: string;
      name?: string;
      address?: { road?: string; city?: string; town?: string; village?: string };
    };
    const road = data.address?.road || data.name;
    const city = data.address?.city || data.address?.town || data.address?.village;
    return {
      lat,
      lng,
      name: road || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      subtitle: city || data.display_name?.split(',').slice(0, 2).join(', '),
    };
  } catch {
    return {
      lat,
      lng,
      name: `Точка (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    };
  }
}

export async function fetchRouteElevation(
  coordinates: [number, number][]
): Promise<{
  samples: ElevationSample[];
  totalAscentM: number;
  totalDescentM: number;
  maxSlopePercent: number;
  minElevationM: number;
  maxElevationM: number;
}> {
  if (coordinates.length < 2) {
    return {
      samples: [],
      totalAscentM: 0,
      totalDescentM: 0,
      maxSlopePercent: 0,
      minElevationM: 0,
      maxElevationM: 0,
    };
  }

  // Sample up to 60 evenly spaced points along the polyline
  const targetCount = Math.min(60, coordinates.length);
  const sampled: [number, number][] = [];
  for (let i = 0; i < targetCount; i++) {
    const idx = Math.round((i / (targetCount - 1)) * (coordinates.length - 1));
    sampled.push(coordinates[idx]);
  }

  // Compute cumulative distance along sampled points
  const distancesKm: number[] = [0];
  for (let i = 1; i < sampled.length; i++) {
    const segM = haversineMeters(
      { lat: sampled[i - 1][1], lng: sampled[i - 1][0] },
      { lat: sampled[i][1], lng: sampled[i][0] }
    );
    distancesKm.push(distancesKm[i - 1] + segM / 1000);
  }

  let elevations: number[] = [];
  try {
    const lats = sampled.map((c) => c[1].toFixed(5)).join(',');
    const lngs = sampled.map((c) => c[0].toFixed(5)).join(',');
    const res = await fetch(
      `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`
    );
    if (res.ok) {
      const json = (await res.json()) as { elevation?: number[] };
      if (Array.isArray(json.elevation) && json.elevation.length === sampled.length) {
        elevations = json.elevation;
      }
    }
  } catch {
    // Graceful fallback handled below
  }

  if (elevations.length !== sampled.length) {
    elevations = sampled.map(() => 140);
  }

  let totalAscentM = 0;
  let totalDescentM = 0;
  let maxSlopePercent = 0;
  let minElevationM = elevations[0];
  let maxElevationM = elevations[0];

  const samples: ElevationSample[] = sampled.map((coord, i) => {
    const ele = elevations[i];
    if (ele < minElevationM) minElevationM = ele;
    if (ele > maxElevationM) maxElevationM = ele;

    let slopePercent = 0;
    if (i > 0) {
      const dEle = ele - elevations[i - 1];
      const dDistM = (distancesKm[i] - distancesKm[i - 1]) * 1000;
      if (dEle > 0) totalAscentM += dEle;
      else totalDescentM += Math.abs(dEle);

      if (dDistM > 15) {
        slopePercent = (dEle / dDistM) * 100;
        if (Math.abs(slopePercent) > maxSlopePercent) {
          maxSlopePercent = Math.abs(slopePercent);
        }
      }
    }

    return {
      distanceKm: distancesKm[i],
      elevationM: ele,
      slopePercent: Math.max(-25, Math.min(25, slopePercent)),
      lat: coord[1],
      lng: coord[0],
    };
  });

  return {
    samples,
    totalAscentM: Math.round(totalAscentM),
    totalDescentM: Math.round(totalDescentM),
    maxSlopePercent: Number(maxSlopePercent.toFixed(1)),
    minElevationM: Math.round(minElevationM),
    maxElevationM: Math.round(maxElevationM),
  };
}

export async function computeOsrmRoute(
  origin: LatLng,
  destination: LatLng,
  mode: TravelMode
): Promise<ComputedRoute> {
  const coordsParam = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;

  const primaryEndpoint =
    mode === 'cycling'
      ? `https://routing.openstreetmap.de/routed-bike/route/v1/bike/${coordsParam}?overview=full&geometries=geojson&steps=true`
      : mode === 'walking'
      ? `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordsParam}?overview=full&geometries=geojson&steps=true`
      : `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coordsParam}?overview=full&geometries=geojson&steps=true`;

  const fallbackEndpoint = `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson&steps=true`;

  let routeData: {
    routes?: Array<{
      distance: number;
      duration: number;
      geometry: { coordinates: [number, number][] };
      legs: Array<{
        steps: Array<{
          distance: number;
          duration: number;
          name: string;
          maneuver: {
            type: string;
            modifier?: string;
            location: [number, number];
          };
        }>;
      }>;
    }>;
  } | null = null;

  try {
    const res = await fetch(primaryEndpoint);
    if (res.ok) {
      routeData = await res.json();
    }
  } catch {
    // Try fallback
  }

  if (!routeData?.routes?.length) {
    const resFallback = await fetch(fallbackEndpoint);
    if (!resFallback.ok) {
      throw new Error('Сервер маршрутизации временно недоступен');
    }
    routeData = await resFallback.json();
  }

  const route = routeData?.routes?.[0];
  if (!route) {
    throw new Error('Маршрут между выбранными точками не найден');
  }

  // Adjust duration estimate if fallback driving server was used for cycling/walking
  let durationS = route.duration;
  if (mode === 'cycling' && durationS < route.distance / 7.5) {
    durationS = route.distance / 4.8; // ~17 km/h average
  } else if (mode === 'walking' && durationS < route.distance / 2.2) {
    durationS = route.distance / 1.35; // ~4.8 km/h average
  }

  const rawSteps = route.legs?.[0]?.steps || [];
  const steps: RouteStep[] = rawSteps.map((s) => ({
    instruction: translateManeuver(s.maneuver.type, s.maneuver.modifier, s.name),
    streetName: s.name || '',
    distanceM: s.distance,
    durationS: s.duration,
    maneuverType: s.maneuver.type,
    maneuverModifier: s.maneuver.modifier,
    location: {
      lng: s.maneuver.location[0],
      lat: s.maneuver.location[1],
    },
  }));

  const elevationStats = await fetchRouteElevation(route.geometry.coordinates);

  return {
    mode,
    coordinates: route.geometry.coordinates,
    distanceM: route.distance,
    durationS,
    steps,
    elevationProfile: elevationStats.samples,
    totalAscentM: elevationStats.totalAscentM,
    totalDescentM: elevationStats.totalDescentM,
    maxSlopePercent: elevationStats.maxSlopePercent,
    minElevationM: elevationStats.minElevationM,
    maxElevationM: elevationStats.maxElevationM,
  };
}

export async function fetchRouteWeather(lat: number, lng: number): Promise<WeatherData> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(
    4
  )}&longitude=${lng.toFixed(
    4
  )}&current=temperature_2m,wind_speed_10m,wind_direction_10m,weather_code,visibility,precipitation&wind_speed_unit=ms`;

  const res = await fetch(url);
  if (!res.ok) throw new Error('Погодный сервис недоступен');

  const data = (await res.json()) as {
    current: {
      temperature_2m: number;
      wind_speed_10m: number;
      wind_direction_10m: number;
      weather_code: number;
      visibility: number;
      precipitation: number;
    };
  };

  return {
    temperatureC: data.current.temperature_2m,
    windSpeedMs: data.current.wind_speed_10m,
    windDirectionDeg: data.current.wind_direction_10m,
    weatherCode: data.current.weather_code,
    weatherLabel: decodeWeatherCode(data.current.weather_code),
    visibilityM: data.current.visibility ?? 10000,
    precipitationMm: data.current.precipitation ?? 0,
  };
}

export async function fetchNearbyPois(
  lat: number,
  lng: number,
  category: PoiCategory
): Promise<PoiPlace[]> {
  const radius = 2500;
  let filter = '';
  if (category === 'fuel') {
    filter = `node["amenity"="fuel"](around:${radius},${lat},${lng});`;
  } else if (category === 'cafe') {
    filter = `node["amenity"~"cafe|restaurant"](around:${radius},${lat},${lng});`;
  } else if (category === 'bike_water') {
    filter = `(node["amenity"="drinking_water"](around:${radius},${lat},${lng});node["shop"="bicycle"](around:${radius},${lat},${lng}););`;
  } else {
    filter = `node["tourism"="viewpoint"](around:${radius * 2},${lat},${lng});`;
  }

  const query = `[out:json][timeout:10];${filter}out body 12;`;

  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      elements?: Array<{
        id: number;
        lat: number;
        lon: number;
        tags?: { name?: string; amenity?: string; shop?: string; tourism?: string };
      }>;
    };
    const defaultLabel: Record<PoiCategory, string> = {
      fuel: 'АЗС',
      cafe: 'Кафе / Питание',
      bike_water: 'Вода / Велосервис',
      viewpoint: 'Видовая точка',
    };

    return (data.elements || []).slice(0, 10).map((el) => ({
      id: String(el.id),
      name: el.tags?.name || defaultLabel[category],
      category,
      lat: el.lat,
      lng: el.lon,
      distanceM: Math.round(haversineMeters({ lat, lng }, { lat: el.lat, lng: el.lon })),
    }));
  } catch {
    return [];
  }
}

export async function fetchOsmSpeedCameras(
  lat: number,
  lng: number,
  radiusM = 5000
): Promise<RoadCamera[]> {
  const query = `[out:json][timeout:10];node["highway"="speed_camera"](around:${radiusM},${lat},${lng});out body 25;`;
  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      elements?: Array<{
        id: number;
        lat: number;
        lon: number;
        tags?: { maxspeed?: string; name?: string; ref?: string };
      }>;
    };

    return (data.elements || []).map((el) => ({
      id: String(el.id),
      lat: el.lat,
      lng: el.lon,
      maxspeed: el.tags?.maxspeed,
      label: el.tags?.name || el.tags?.ref || 'Стационарная камера (OSM)',
    }));
  } catch {
    return [];
  }
}
