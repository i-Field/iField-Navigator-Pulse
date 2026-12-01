import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import {
  ComputedRoute,
  LatLng,
  MapLayerStyle,
  PlacePoint,
  PoiPlace,
  PotholeEvent,
  RoadCamera,
} from '../types/navigation';
import { degToMils, formatCoordDms } from '../utils/geoAndExport';

interface MapStageProps {
  origin: PlacePoint | null;
  destination: PlacePoint | null;
  route: ComputedRoute | null;
  insTrack: [number, number][];
  vehiclePos: LatLng;
  vehicleHeading: number;
  potholes: PotholeEvent[];
  pois: PoiPlace[];
  cameras: RoadCamera[];
  camerasEnabled: boolean;
  is3D: boolean;
  followVehicle: boolean;
  mapLayer: MapLayerStyle;
  pickTarget: 'origin' | 'destination' | 'ins_start' | null;
  onChangeMapLayer: (layer: MapLayerStyle) => void;
  onToggleCameras: () => void;
  onMapClick: (coords: LatLng) => void;
  onUseCenterCoords: (coords: LatLng) => void;
  onSelectPoiAsDestination: (poi: PoiPlace) => void;
  onFocusToggle3D: () => void;
  onFocusToggleFollow: () => void;
  onRecenter: () => void;
}

function resolveMapStyle(layer: MapLayerStyle): string | maplibregl.StyleSpecification {
  if (layer === 'tactical') {
    return 'https://tiles.openfreemap.org/styles/dark';
  }
  if (layer === 'day') {
    return 'https://tiles.openfreemap.org/styles/liberty';
  }
  if (layer === 'satellite') {
    return {
      version: 8,
      sources: {
        'esri-satellite': {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: '© Esri · Maxar · Earthstar Geographics',
        },
      },
      layers: [
        {
          id: 'esri-satellite-layer',
          type: 'raster',
          source: 'esri-satellite',
          minzoom: 0,
          maxzoom: 19,
        },
      ],
    };
  }
  // terrain / topo
  return {
    version: 8,
    sources: {
      'open-topo': {
        type: 'raster',
        tiles: [
          'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
          'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
          'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
        ],
        tileSize: 256,
        maxzoom: 17,
        attribution: '© OpenStreetMap · SRTM · OpenTopoMap',
      },
    },
    layers: [
      {
        id: 'open-topo-layer',
        type: 'raster',
        source: 'open-topo',
        minzoom: 0,
        maxzoom: 17,
      },
    ],
  };
}

function buildOsmFallbackStyle(): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {
      'osm-fallback': {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '© OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'osm-fallback-layer',
        type: 'raster',
        source: 'osm-fallback',
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  };
}

export function MapStage({
  origin,
  destination,
  route,
  insTrack,
  vehiclePos,
  vehicleHeading,
  potholes,
  pois,
  cameras,
  camerasEnabled,
  is3D,
  followVehicle,
  mapLayer,
  pickTarget,
  onChangeMapLayer,
  onToggleCameras,
  onMapClick,
  onUseCenterCoords,
  onSelectPoiAsDestination,
  onFocusToggle3D,
  onFocusToggleFollow,
  onRecenter,
}: MapStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const originMarkerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);
  const vehicleMarkerRef = useRef<maplibregl.Marker | null>(null);
  const potholeMarkersRef = useRef<maplibregl.Marker[]>([]);
  const poiMarkersRef = useRef<maplibregl.Marker[]>([]);
  const cameraMarkersRef = useRef<maplibregl.Marker[]>([]);
  const onMapClickRef = useRef(onMapClick);
  const routeRef = useRef(route);
  const fittedRouteRef = useRef<ComputedRoute | null>(null);
  const insTrackRef = useRef(insTrack);
  const prevLayerRef = useRef<MapLayerStyle>(mapLayer);
  const fallbackAppliedRef = useRef(false);
  const mapLoadedRef = useRef(false);

  const [mapCenter, setMapCenter] = useState<LatLng>(vehiclePos);
  const [showCrosshair, setShowCrosshair] = useState(true);

  onMapClickRef.current = onMapClick;
  routeRef.current = route;
  insTrackRef.current = insTrack;

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: resolveMapStyle(mapLayer),
      center: [vehiclePos.lng, vehiclePos.lat],
      zoom: 13.5,
      pitch: is3D ? 50 : 0,
      bearing: 0,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    map.on('load', () => {
      mapLoadedRef.current = true;
      ensureRouteAndInsLayers(map);
      if (routeRef.current) {
        updateRouteSource(map, routeRef.current);
      }
      if (insTrackRef.current.length > 0) {
        updateInsSource(map, insTrackRef.current);
      }
    });

    map.on('move', () => {
      const c = map.getCenter();
      setMapCenter({ lat: c.lat, lng: c.lng });
    });

    map.on('error', (err) => {
      if (!fallbackAppliedRef.current && !mapLoadedRef.current && err?.error) {
        fallbackAppliedRef.current = true;
        map.setStyle(buildOsmFallbackStyle());
      }
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      onMapClickRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    });

    mapRef.current = map;

    return () => {
      mapLoadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch basemap layer cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || prevLayerRef.current === mapLayer) return;
    prevLayerRef.current = mapLayer;
    fallbackAppliedRef.current = false;
    mapLoadedRef.current = false;
    map.setStyle(resolveMapStyle(mapLayer));
    map.once('style.load', () => {
      mapLoadedRef.current = true;
      ensureRouteAndInsLayers(map);
      if (routeRef.current) {
        updateRouteSource(map, routeRef.current);
      }
      if (insTrackRef.current.length > 0) {
        updateInsSource(map, insTrackRef.current);
      }
    });
  }, [mapLayer]);

  // Update 3D pitch
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      pitch: is3D ? 52 : 0,
      duration: 450,
    });
  }, [is3D]);

  // Cursor hint when picking point on map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = pickTarget ? 'crosshair' : '';
  }, [pickTarget]);

  // Render route polyline and fit bounds ONLY when route changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyRoute = () => {
      ensureRouteAndInsLayers(map);
      updateRouteSource(map, route);

      if (
        route &&
        route.coordinates.length > 1 &&
        fittedRouteRef.current !== route &&
        !followVehicle
      ) {
        fittedRouteRef.current = route;
        const bounds = new maplibregl.LngLatBounds(
          route.coordinates[0],
          route.coordinates[0]
        );
        for (const coord of route.coordinates) {
          bounds.extend(coord);
        }
        map.fitBounds(bounds, {
          padding: { top: 76, bottom: 86, left: 50, right: 50 },
          duration: 700,
          pitch: is3D ? 45 : 0,
        });
      }
    };

    if (mapLoadedRef.current && map.isStyleLoaded()) {
      applyRoute();
    } else {
      map.once('style.load', applyRoute);
      return () => {
        map.off('style.load', applyRoute);
      };
    }
  }, [route, is3D, followVehicle]);

  // Render INS Dead-Reckoning Trajectory
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (mapLoadedRef.current && map.isStyleLoaded()) {
      ensureRouteAndInsLayers(map);
      updateInsSource(map, insTrack);
    }
  }, [insTrack]);

  // Origin & Destination markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (originMarkerRef.current) {
      originMarkerRef.current.remove();
      originMarkerRef.current = null;
    }
    if (origin) {
      const el = document.createElement('div');
      el.className =
        'w-7 h-7 rounded bg-emerald-500 text-slate-950 font-mono font-bold text-xs flex items-center justify-center border-2 border-white shadow-lg';
      el.textContent = 'A';
      originMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([origin.lng, origin.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 16 }).setHTML(
            `<div class="text-xs font-semibold">Старт: ${escapeHtml(origin.name)}</div>`
          )
        )
        .addTo(map);
    }

    if (destMarkerRef.current) {
      destMarkerRef.current.remove();
      destMarkerRef.current = null;
    }
    if (destination) {
      const el = document.createElement('div');
      el.className =
        'w-7 h-7 rounded bg-amber-500 text-slate-950 font-mono font-bold text-xs flex items-center justify-center border-2 border-white shadow-lg';
      el.textContent = 'B';
      destMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([destination.lng, destination.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 16 }).setHTML(
            `<div class="text-xs font-semibold">Цель: ${escapeHtml(destination.name)}</div>`
          )
        )
        .addTo(map);
    }
  }, [origin, destination]);

  // Live Vehicle Marker & Follow Camera
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!vehicleMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'w-9 h-9 flex items-center justify-center pointer-events-none';
      el.innerHTML = `
        <svg viewBox="0 0 36 36" class="w-9 h-9 drop-shadow-[0_2px_8px_rgba(34,197,94,0.9)]">
          <circle cx="18" cy="18" r="14" fill="rgba(34,197,94,0.18)" stroke="#22C55E" stroke-width="1.5"/>
          <polygon points="18,6 25,27 18,22 11,27" fill="#22C55E" stroke="#FFFFFF" stroke-width="1.4" stroke-linejoin="round"/>
        </svg>
      `;
      vehicleMarkerRef.current = new maplibregl.Marker({
        element: el,
        rotationAlignment: 'map',
      })
        .setLngLat([vehiclePos.lng, vehiclePos.lat])
        .addTo(map);
    } else {
      vehicleMarkerRef.current.setLngLat([vehiclePos.lng, vehiclePos.lat]);
      vehicleMarkerRef.current.setRotation(vehicleHeading);
    }

    if (followVehicle) {
      map.easeTo({
        center: [vehiclePos.lng, vehiclePos.lat],
        bearing: vehicleHeading,
        zoom: Math.max(map.getZoom(), 15.5),
        pitch: is3D ? 56 : 0,
        duration: 380,
      });
    }
  }, [vehiclePos, vehicleHeading, followVehicle, is3D]);

  // Pothole / Rough Road Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    potholeMarkersRef.current.forEach((m) => m.remove());
    potholeMarkersRef.current = [];

    potholes.slice(-50).forEach((p) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.ariaLabel = 'Обнаруженная неровность';
      const isSevere = p.severity === 'severe';
      el.className = `w-4 h-4 rounded-full border-2 border-white shadow-md transition-transform hover:scale-125 ${
        isSevere ? 'bg-rose-500' : 'bg-amber-400'
      }`;

      const timeStr = new Date(p.timestamp).toLocaleTimeString('ru-RU', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const label = isSevere ? 'Сильная яма / удар' : 'Неровный участок';

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([p.lng, p.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 10 }).setHTML(`
            <div class="text-xs space-y-1">
              <div class="font-semibold ${isSevere ? 'text-rose-400' : 'text-amber-400'}">${label}</div>
              <div class="font-mono text-slate-300">Импульс: ${p.peakDeltaMs2.toFixed(1)} м/с² · ${Math.round(p.speedKmh)} км/ч</div>
              <div class="text-slate-400">${timeStr}</div>
            </div>
          `)
        )
        .addTo(map);
      potholeMarkersRef.current.push(marker);
    });
  }, [potholes]);

  // POI Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    poiMarkersRef.current.forEach((m) => m.remove());
    poiMarkersRef.current = [];

    pois.forEach((poi) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className =
        'w-6 h-6 rounded bg-emerald-500 text-slate-950 font-mono text-[11px] font-bold border border-white shadow flex items-center justify-center hover:scale-110 transition-transform';
      el.textContent =
        poi.category === 'fuel'
          ? 'А'
          : poi.category === 'cafe'
          ? 'К'
          : poi.category === 'bike_water'
          ? 'В'
          : 'О';

      const popupNode = document.createElement('div');
      popupNode.className = 'text-xs space-y-1.5 min-w-[160px]';
      popupNode.innerHTML = `
        <div class="font-semibold text-slate-100">${escapeHtml(poi.name)}</div>
        <div class="font-mono text-slate-400">${poi.distanceM ?? 0} м от точки</div>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'w-full mt-1 px-2 py-1 rounded bg-emerald-500 text-slate-950 font-semibold text-[11px] hover:bg-emerald-400 transition-colors';
      btn.textContent = 'Маршрут сюда';
      btn.onclick = () => onSelectPoiAsDestination(poi);
      popupNode.appendChild(btn);

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([poi.lng, poi.lat])
        .setPopup(new maplibregl.Popup({ offset: 12 }).setDOMContent(popupNode))
        .addTo(map);
      poiMarkersRef.current.push(marker);
    });
  }, [pois, onSelectPoiAsDestination]);

  // Speed / Road Cameras from OpenStreetMap
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    cameraMarkersRef.current.forEach((m) => m.remove());
    cameraMarkersRef.current = [];

    if (!camerasEnabled) return;

    cameras.forEach((cam) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className =
        'w-6 h-6 rounded-full bg-rose-500 text-white font-mono text-[10px] font-bold border-2 border-white shadow flex items-center justify-center hover:scale-110 transition-transform';
      el.textContent = cam.maxspeed ? cam.maxspeed.replace(/\D/g, '') || 'C' : 'C';

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([cam.lng, cam.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 10 }).setHTML(`
            <div class="text-xs space-y-1">
              <div class="font-semibold text-rose-400">${escapeHtml(cam.label)}</div>
              <div class="font-mono text-slate-300">Лимит: ${escapeHtml(cam.maxspeed || 'не указан')}</div>
              <div class="text-[11px] text-slate-400">Источник: OpenStreetMap</div>
            </div>
          `)
        )
        .addTo(map);
      cameraMarkersRef.current.push(marker);
    });
  }, [cameras, camerasEnabled]);

  const layerItems: Array<{ id: MapLayerStyle; label: string }> = [
    { id: 'tactical', label: 'Тактика' },
    { id: 'satellite', label: 'Спутник' },
    { id: 'terrain', label: 'Рельеф' },
    { id: 'day', label: 'День' },
  ];

  return (
    <div className="relative w-full h-full min-h-[240px] bg-[#060907]">
      <div ref={containerRef} className="w-full h-full" />

      {/* Center Tactical Reticle */}
      {showCrosshair && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
          <svg viewBox="0 0 44 44" className="w-9 h-9 opacity-65">
            <circle cx="22" cy="22" r="10" fill="none" stroke="#22C55E" strokeWidth="1" />
            <line x1="22" y1="3" x2="22" y2="14" stroke="#22C55E" strokeWidth="1" />
            <line x1="22" y1="30" x2="22" y2="41" stroke="#22C55E" strokeWidth="1" />
            <line x1="3" y1="22" x2="14" y2="22" stroke="#22C55E" strokeWidth="1" />
            <line x1="30" y1="22" x2="41" y2="22" stroke="#22C55E" strokeWidth="1" />
          </svg>
        </div>
      )}

      {/* Map Floating Controls (Top-Left, clear of top-right MapLibre controls) */}
      <div className="absolute top-3 left-3 right-14 z-10 flex flex-col gap-1.5 pointer-events-none">
        {/* Basemap Layer Switcher: Тактика / Спутник / Рельеф / День */}
        <div className="pointer-events-auto inline-flex w-fit items-center p-0.5 rounded-lg bg-[#0B110D]/90 border border-emerald-900/60 backdrop-blur-md">
          {layerItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeMapLayer(item.id)}
              className={`min-h-[30px] px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                mapLayer === item.id
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Camera & Reticle Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onFocusToggle3D}
            className={`pointer-events-auto min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-medium border backdrop-blur-md transition-colors whitespace-nowrap ${
              is3D
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/60 font-semibold'
                : 'bg-[#0B110D]/85 text-slate-300 border-slate-700 hover:border-slate-500'
            }`}
          >
            {is3D ? '3D: Вкл' : '2D'}
          </button>

          <button
            type="button"
            onClick={onFocusToggleFollow}
            className={`pointer-events-auto min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-medium border backdrop-blur-md transition-colors whitespace-nowrap ${
              followVehicle
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/60 font-semibold'
                : 'bg-[#0B110D]/85 text-slate-300 border-slate-700 hover:border-slate-500'
            }`}
          >
            {followVehicle ? 'Ведение: Вкл' : 'Свободная'}
          </button>

          <button
            type="button"
            onClick={onRecenter}
            className="pointer-events-auto min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#0B110D]/85 text-slate-300 border border-slate-700 hover:border-emerald-500/60 backdrop-blur-md transition-colors whitespace-nowrap"
          >
            Центр
          </button>

          <button
            type="button"
            onClick={() => setShowCrosshair((s) => !s)}
            className={`pointer-events-auto min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-medium border backdrop-blur-md transition-colors whitespace-nowrap ${
              showCrosshair
                ? 'bg-[#0B110D]/85 text-emerald-400 border-emerald-800'
                : 'bg-[#0B110D]/85 text-slate-400 border-slate-700'
            }`}
          >
            Прицел
          </button>

          <button
            type="button"
            onClick={onToggleCameras}
            className={`pointer-events-auto min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-medium border backdrop-blur-md transition-colors whitespace-nowrap ${
              camerasEnabled
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/60 font-semibold'
                : 'bg-[#0B110D]/85 text-slate-300 border-slate-700 hover:border-slate-500'
            }`}
          >
            Камеры OSM{camerasEnabled && cameras.length > 0 ? ` (${cameras.length})` : ''}
          </button>
        </div>
      </div>

      {/* Bottom-Left Tactical Coordinate & Azimuth Readout */}
      <div className="absolute bottom-3 left-3 z-10 max-w-[85vw] rounded-lg bg-[#0B110D]/90 border border-emerald-900/60 backdrop-blur-md px-3 py-1.5 text-[11px] font-mono tabular-nums text-emerald-300 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>
          {formatCoordDms(mapCenter.lat, true)} {formatCoordDms(mapCenter.lng, false)}
        </span>
        <span className="text-slate-400">·</span>
        <span className="text-amber-400">
          Азимут {String(Math.round(vehicleHeading)).padStart(3, '0')}° ({degToMils(vehicleHeading)} д.у.)
        </span>
        <button
          type="button"
          onClick={() => onUseCenterCoords(mapCenter)}
          className="text-emerald-400 underline hover:text-emerald-300 font-sans font-medium"
        >
          Задать старт
        </button>
      </div>

      {/* Pick-on-map instruction banner */}
      {pickTarget && (
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-10 px-4 py-2 rounded-lg bg-[#0B110D]/95 border border-emerald-500 text-xs text-emerald-200 shadow-lg backdrop-blur-md whitespace-nowrap">
          Нажмите на карту, чтобы указать{' '}
          <span className="font-semibold text-white">
            {pickTarget === 'origin'
              ? 'точку старта (A)'
              : pickTarget === 'destination'
              ? 'цель (B)'
              : 'свою позицию без GPS'}
          </span>
        </div>
      )}
    </div>
  );
}

function ensureRouteAndInsLayers(map: maplibregl.Map) {
  if (!map.getSource('active-route')) {
    map.addSource('active-route', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer('active-route-casing')) {
    map.addLayer({
      id: 'active-route-casing',
      type: 'line',
      source: 'active-route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#052E16',
        'line-width': 8,
        'line-opacity': 0.85,
      },
    });
  }
  if (!map.getLayer('active-route-line')) {
    map.addLayer({
      id: 'active-route-line',
      type: 'line',
      source: 'active-route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#22C55E',
        'line-width': 4,
        'line-opacity': 0.95,
      },
    });
  }

  if (!map.getSource('ins-track')) {
    map.addSource('ins-track', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer('ins-track-line')) {
    map.addLayer({
      id: 'ins-track-line',
      type: 'line',
      source: 'ins-track',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#F59E0B',
        'line-width': 3.5,
        'line-dasharray': [2, 1.5],
      },
    });
  }
}

function updateRouteSource(map: maplibregl.Map, route: ComputedRoute | null) {
  const source = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
  if (!source) return;
  if (!route || route.coordinates.length < 2) {
    source.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  source.setData({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: route.coordinates },
  });
}

function updateInsSource(map: maplibregl.Map, insTrack: [number, number][]) {
  const source = map.getSource('ins-track') as maplibregl.GeoJSONSource | undefined;
  if (!source) return;
  if (insTrack.length < 2) {
    source.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  source.setData({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: insTrack },
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
