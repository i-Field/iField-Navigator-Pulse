import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bike,
  Car,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  Footprints,
  MapPin,
  Navigation,
  Play,
  Radio,
  RotateCcw,
  Satellite,
  Search,
  Square,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ElevationWeatherPanel } from './components/ElevationWeatherPanel';
import { GMeterGauge } from './components/GMeterGauge';
import { HudOverlay } from './components/HudOverlay';
import { MapStage } from './components/MapStage';
import { ProModal } from './components/ProModal';
import { TelemetryCharts } from './components/TelemetryCharts';
import {
  computeOsrmRoute,
  fetchNearbyPois,
  fetchOsmSpeedCameras,
  fetchRouteWeather,
  reverseGeocode,
  searchPlaces,
} from './services/openMapApi';
import {
  AccelTimerState,
  ComputedRoute,
  InsMode,
  InsState,
  LatLng,
  MapLayerStyle,
  NavSourceMode,
  PlacePoint,
  PoiCategory,
  PoiPlace,
  PotholeEvent,
  RoadCamera,
  SensorPermissions,
  TelegramUserContext,
  TelemetrySample,
  TravelMode,
  WeatherData,
  WorkspaceTab,
} from './types/navigation';
import {
  computeBearing,
  degToMils,
  exportTelemetryCsv,
  exportTrackGpx,
  formatDistance,
  formatDuration,
  haversineMeters,
  moveLatLngByBearing,
} from './utils/geoAndExport';
import {
  fetchTelegramEntitlement,
  initTelegramMiniApp,
} from './utils/telegramWebApp';

interface PresetRouteDef {
  id: string;
  label: string;
  origin: PlacePoint;
  destination: PlacePoint;
}

const PRESET_ROUTES: PresetRouteDef[] = [
  {
    id: 'moscow-hills',
    label: 'Москва: Воробьёвы горы → Парк Горького',
    origin: { lat: 55.7099, lng: 37.5425, name: 'Смотровая Воробьёвы горы' },
    destination: { lat: 55.7298, lng: 37.6012, name: 'Парк Горького' },
  },
  {
    id: 'medeo',
    label: 'Алматы: Медео → Шымбулак (горный серпантин)',
    origin: { lat: 43.1574, lng: 77.0589, name: 'Каток Медео' },
    destination: { lat: 43.1282, lng: 77.0806, name: 'Шымбулак' },
  },
  {
    id: 'sochi',
    label: 'Сочи: Эсто-Садок → Роза Пик',
    origin: { lat: 43.6811, lng: 40.2647, name: 'Эсто-Садок' },
    destination: { lat: 43.6713, lng: 40.2981, name: 'Роза Хутор' },
  },
];

export default function App() {
  const [mapLayer, setMapLayer] = useState<MapLayerStyle>('tactical');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('navigation');
  const [hudOpen, setHudOpen] = useState(false);

  // Navigation source mode: 'gps' | 'ins' | 'sim'
  const [navSource, setNavSource] = useState<NavSourceMode>('gps');

  // Route & Search State
  const [travelMode, setTravelMode] = useState<TravelMode>('driving');
  const [origin, setOrigin] = useState<PlacePoint | null>(PRESET_ROUTES[0].origin);
  const [destination, setDestination] = useState<PlacePoint | null>(
    PRESET_ROUTES[0].destination
  );
  const [originInput, setOriginInput] = useState(PRESET_ROUTES[0].origin.name);
  const [destInput, setDestInput] = useState(PRESET_ROUTES[0].destination.name);
  const [searchResults, setSearchResults] = useState<PlacePoint[]>([]);
  const [searchingFor, setSearchingFor] = useState<'origin' | 'destination' | null>(null);
  const [pickTarget, setPickTarget] = useState<'origin' | 'destination' | 'ins_start' | null>(
    null
  );

  const [route, setRoute] = useState<ComputedRoute | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Weather & POI State
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [pois, setPois] = useState<PoiPlace[]>([]);
  const [poiLoading, setPoiLoading] = useState(false);

  // Map Camera State
  const [is3D, setIs3D] = useState(true);
  const [followVehicle, setFollowVehicle] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);

  // Live Vehicle & Telemetry State
  const [vehiclePos, setVehiclePos] = useState<LatLng>(PRESET_ROUTES[0].origin);
  const [vehicleHeading, setVehicleHeading] = useState(45);
  const [currentSpeedKmh, setCurrentSpeedKmh] = useState(0);
  const [currentGx, setCurrentGx] = useState(0);
  const [currentGy, setCurrentGy] = useState(0);
  const [currentGz, setCurrentGz] = useState(0);
  const [currentPitchDeg, setCurrentPitchDeg] = useState(0);
  const [currentRollDeg, setCurrentRollDeg] = useState(0);
  const [currentAltitudeM, setCurrentAltitudeM] = useState(140);
  const [currentSlopePercent, setCurrentSlopePercent] = useState(0);
  const [gTrail, setGTrail] = useState<Array<{ gx: number; gy: number }>>([]);
  const [samples, setSamples] = useState<TelemetrySample[]>([]);
  const [potholes, setPotholes] = useState<PotholeEvent[]>([]);
  const [potholeThreshold, setPotholeThreshold] = useState(6.5);
  const [recentPothole, setRecentPothole] = useState<PotholeEvent | null>(null);

  // Manual INS (GPS-free Dead Reckoning) State
  const [insCoordInput, setInsCoordInput] = useState(
    `${PRESET_ROUTES[0].origin.lat.toFixed(5)}, ${PRESET_ROUTES[0].origin.lng.toFixed(5)}`
  );
  const [insState, setInsState] = useState<InsState>({
    active: false,
    mode: 'pdr',
    stepLengthM: 0.75,
    stepsCount: 0,
    distanceTraveledM: 0,
    estimatedDriftM: 0,
    compassHeadingDeg: null,
    startedAt: null,
    track: [],
  });

  // Drag / Acceleration Timer
  const [accelTimer, setAccelTimer] = useState<AccelTimerState>({
    status: 'armed',
    startTime: null,
    time0to60: null,
    time0to100: null,
    maxSpeedKmh: 0,
    peakAccelG: 0,
    peakBrakeG: 0,
    peakLatG: 0,
  });

  // Sensors & Simulation
  const [sensors, setSensors] = useState<SensorPermissions>({
    gpsActive: false,
    gpsAccuracyM: null,
    gpsError: null,
    motionActive: false,
    motionNeedsIosPrompt:
      typeof window !== 'undefined' &&
      typeof (
        window as unknown as {
          DeviceMotionEvent?: { requestPermission?: () => Promise<string> };
        }
      ).DeviceMotionEvent?.requestPermission === 'function',
    motionError: null,
  });
  const [simRunning, setSimRunning] = useState(false);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [distanceToStepM, setDistanceToStepM] = useState<number | null>(null);
  const [remainingDistanceM, setRemainingDistanceM] = useState<number | null>(null);

  // Mobile console collapse & OSM Road Cameras & Telegram Stars Pro
  const [mobilePanelCollapsed, setMobilePanelCollapsed] = useState(false);
  const [camerasEnabled, setCamerasEnabled] = useState(false);
  const [cameras, setCameras] = useState<RoadCamera[]>([]);
  const [proModalOpen, setProModalOpen] = useState(false);
  const [tgContext, setTgContext] = useState<TelegramUserContext>({
    isTelegram: false,
    isPro: false,
  });
  const workerApiUrl =
    (import.meta.env.VITE_WORKER_API_URL as string | undefined) ||
    (typeof window !== 'undefined' ? window.location.origin : '');

  // Refs for callbacks / 60Hz sensor loop (prevents listener re-registration)
  const gpsWatchRef = useRef<number | null>(null);
  const simProgressRef = useRef(0);
  const lastSpokenStepRef = useRef<number>(-1);
  const lastPotholeTimeRef = useRef<number>(0);
  const lastStepTimeRef = useRef<number>(0);
  const insVelocityMsRef = useRef<number>(0);
  const lastMotionTimeRef = useRef<number>(Date.now());
  const prevSpeedRef = useRef<number>(0);
  const prevHeadingRef = useRef<number>(45);
  const vehiclePosRef = useRef(vehiclePos);
  const vehicleHeadingRef = useRef(vehicleHeading);
  const currentSpeedRef = useRef(currentSpeedKmh);
  const currentPitchRef = useRef(currentPitchDeg);
  const currentRollRef = useRef(currentRollDeg);
  const currentAltitudeRef = useRef(currentAltitudeM);
  const gpsActiveRef = useRef(sensors.gpsActive);
  const potholeThresholdRef = useRef(potholeThreshold);
  const voiceEnabledRef = useRef(voiceEnabled);
  const insStateRef = useRef(insState);

  vehiclePosRef.current = vehiclePos;
  vehicleHeadingRef.current = vehicleHeading;
  currentSpeedRef.current = currentSpeedKmh;
  currentPitchRef.current = currentPitchDeg;
  currentRollRef.current = currentRollDeg;
  currentAltitudeRef.current = currentAltitudeM;
  gpsActiveRef.current = sensors.gpsActive;
  potholeThresholdRef.current = potholeThreshold;
  voiceEnabledRef.current = voiceEnabled;
  insStateRef.current = insState;

  // Initialize Telegram Mini App context if opened inside Telegram
  useEffect(() => {
    const ctx = initTelegramMiniApp();
    setTgContext(ctx);
    if (ctx.isTelegram && ctx.initData && workerApiUrl) {
      fetchTelegramEntitlement(workerApiUrl, ctx.initData).then((isPro) => {
        if (isPro) setTgContext((prev) => ({ ...prev, isPro: true }));
      });
    }
  }, [workerApiUrl]);

  // Sync dark/light class with mapLayer ('day' switches to daylight UI, others stay tactical obsidian)
  useEffect(() => {
    const root = document.documentElement;
    if (mapLayer === 'day') root.classList.remove('dark');
    else root.classList.add('dark');
  }, [mapLayer]);

  const speakCue = useCallback((text: string) => {
    if (
      !voiceEnabledRef.current ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window)
    ) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'ru-RU';
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    } catch {
      // Speech synthesis unsupported
    }
  }, []);

  const registerPothole = useCallback(
    (
      lat: number,
      lng: number,
      peakDeltaMs2: number,
      speedKmh: number,
      source: PotholeEvent['source']
    ) => {
      const now = Date.now();
      if (source !== 'manual' && now - lastPotholeTimeRef.current < 1800) {
        return;
      }
      lastPotholeTimeRef.current = now;
      const evt: PotholeEvent = {
        id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
        lat,
        lng,
        timestamp: now,
        severity: peakDeltaMs2 >= potholeThresholdRef.current + 3.5 ? 'severe' : 'moderate',
        peakDeltaMs2,
        speedKmh,
        source,
      };
      setPotholes((prev) => [...prev.slice(-149), evt]);
      setRecentPothole(evt);
      setTimeout(() => {
        setRecentPothole((cur) => (cur?.id === evt.id ? null : cur));
      }, 3200);
    },
    []
  );

  const updateTelemetryMetrics = useCallback(
    (
      speedKmh: number,
      gx: number,
      gy: number,
      gz: number,
      pitchDeg: number,
      rollDeg: number,
      pos: LatLng,
      heading: number,
      altM: number
    ) => {
      const now = Date.now();
      const roughness = Math.min(100, Math.abs(gz) * 9.5);

      setCurrentSpeedKmh(speedKmh);
      setCurrentGx(gx);
      setCurrentGy(gy);
      setCurrentGz(gz);
      setCurrentPitchDeg(pitchDeg);
      setCurrentRollDeg(rollDeg);
      setCurrentAltitudeM(altM);

      setGTrail((prev) => [...prev.slice(-18), { gx, gy }]);

      setSamples((prev) => [
        ...prev.slice(-399),
        {
          timestamp: now,
          lat: pos.lat,
          lng: pos.lng,
          speedKmh,
          altitudeM: altM,
          headingDeg: heading,
          gx,
          gy,
          gz,
          roughness,
          pitchDeg,
          rollDeg,
        },
      ]);

      setAccelTimer((prev) => {
        const next = { ...prev };
        if (speedKmh > next.maxSpeedKmh) next.maxSpeedKmh = speedKmh;
        if (gy > next.peakAccelG) next.peakAccelG = gy;
        if (gy < 0 && Math.abs(gy) > next.peakBrakeG) next.peakBrakeG = Math.abs(gy);
        if (Math.abs(gx) > next.peakLatG) next.peakLatG = Math.abs(gx);

        if (next.status === 'armed' && speedKmh >= 4) {
          next.status = 'running';
          next.startTime = now;
        }
        if (next.status === 'running' && next.startTime !== null) {
          const elapsedS = (now - next.startTime) / 1000;
          if (next.time0to60 === null && speedKmh >= 60) {
            next.time0to60 = elapsedS;
          }
          if (next.time0to100 === null && speedKmh >= 100) {
            next.time0to100 = elapsedS;
            next.status = 'finished';
          }
        }
        return next;
      });
    },
    []
  );

  // Build route
  const buildRoute = useCallback(
    async (orig: PlacePoint, dest: PlacePoint, mode: TravelMode) => {
      setRouteLoading(true);
      setRouteError(null);
      setSimRunning(false);
      simProgressRef.current = 0;
      lastSpokenStepRef.current = -1;
      setActiveStepIndex(0);

      try {
        const computed = await computeOsrmRoute(orig, dest, mode);
        setRoute(computed);
        if (!insStateRef.current.active) {
          setVehiclePos({ lat: orig.lat, lng: orig.lng });
          setInsCoordInput(`${orig.lat.toFixed(5)}, ${orig.lng.toFixed(5)}`);
        }
        setRemainingDistanceM(computed.distanceM);
        if (computed.steps.length > 0) {
          setDistanceToStepM(computed.steps[0].distanceM);
        }
        if (computed.elevationProfile.length > 0) {
          setCurrentAltitudeM(computed.elevationProfile[0].elevationM);
          setCurrentSlopePercent(computed.elevationProfile[0].slopePercent);
        }

        const midCoord = computed.coordinates[Math.floor(computed.coordinates.length / 2)];
        if (midCoord) {
          setWeatherLoading(true);
          fetchRouteWeather(midCoord[1], midCoord[0])
            .then((w) => setWeather(w))
            .catch(() => setWeather(null))
            .finally(() => setWeatherLoading(false));
        }
      } catch (err) {
        setRouteError(err instanceof Error ? err.message : 'Ошибка расчёта маршрута');
      } finally {
        setRouteLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (origin && destination) {
      buildRoute(origin, destination, travelMode);
    }
  }, [origin, destination, travelMode, buildRoute]);

  useEffect(() => {
    if (!searchingFor) return;
    const query = searchingFor === 'origin' ? originInput : destInput;
    if (query.trim().length < 2) {
      setSearchResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(query, controller.signal)
        .then((res) => setSearchResults(res))
        .catch(() => {
          if (!controller.signal.aborted) setSearchResults([]);
        });
    }, 480);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [originInput, destInput, searchingFor]);

  // Request iOS / Browser Motion + Orientation Permissions
  const requestMotionAndOrientation = async (): Promise<boolean> => {
    let granted = true;

    const dmEvent = window.DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (dmEvent && typeof dmEvent.requestPermission === 'function') {
      try {
        const perm = await dmEvent.requestPermission();
        if (perm !== 'granted') granted = false;
      } catch {
        granted = false;
      }
    }

    const doEvent = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (doEvent && typeof doEvent.requestPermission === 'function') {
      try {
        const permO = await doEvent.requestPermission();
        if (permO !== 'granted') granted = false;
      } catch {
        granted = false;
      }
    }

    if (granted) {
      setSensors((s) => ({
        ...s,
        motionActive: true,
        motionNeedsIosPrompt: false,
        motionError: null,
      }));
    } else {
      setSensors((s) => ({
        ...s,
        motionError: 'Разрешите доступ к датчикам движения в настройках Safari',
      }));
    }
    return granted;
  };

  const enableGpsAndSensors = async () => {
    setSimRunning(false);
    setInsState((s) => ({ ...s, active: false }));
    setNavSource('gps');

    await requestMotionAndOrientation();

    if (!('geolocation' in navigator)) {
      setSensors((s) => ({ ...s, gpsError: 'Геолокация не поддерживается браузером' }));
      return;
    }

    if (gpsWatchRef.current !== null) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
    }

    gpsWatchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, speed, heading, altitude, accuracy } = pos.coords;
        const speedKmh = speed && speed > 0 ? speed * 3.6 : 0;
        const nextHeading =
          heading !== null && !Number.isNaN(heading) ? heading : prevHeadingRef.current;
        prevHeadingRef.current = nextHeading;

        const nextPos = { lat: latitude, lng: longitude };
        setVehiclePos(nextPos);
        setVehicleHeading(nextHeading);
        setCurrentSpeedKmh(speedKmh);
        if (altitude !== null) setCurrentAltitudeM(altitude);

        setSensors((s) => ({
          ...s,
          gpsActive: true,
          gpsAccuracyM: Math.round(accuracy),
          gpsError: null,
        }));

        if (!origin) {
          setOrigin({ lat: latitude, lng: longitude, name: 'Моё местоположение' });
          setOriginInput('Моё местоположение');
        }
      },
      (err) => {
        setSensors((s) => ({
          ...s,
          gpsActive: false,
          gpsError:
            err.code === 1
              ? 'Разрешите доступ к геолокации в браузере'
              : 'Сигнал GPS временно недоступен',
        }));
      },
      { enableHighAccuracy: true, maximumAge: 500, timeout: 10000 }
    );
  };

  // Start / Stop GPS-Free Inertial Dead-Reckoning (INS) Mode
  const parseManualCoords = (raw: string): LatLng | null => {
    const parts = raw
      .replace(/;/g, ',')
      .split(',')
      .map((s) => parseFloat(s.trim()));
    if (
      parts.length >= 2 &&
      Number.isFinite(parts[0]) &&
      Number.isFinite(parts[1]) &&
      Math.abs(parts[0]) <= 90 &&
      Math.abs(parts[1]) <= 180
    ) {
      return { lat: parts[0], lng: parts[1] };
    }
    return null;
  };

  const toggleInsMode = async () => {
    if (insState.active) {
      setInsState((s) => ({ ...s, active: false }));
      setNavSource('gps');
      setCurrentSpeedKmh(0);
      return;
    }

    // Stop GPS completely so we truly operate without geolocation!
    if (gpsWatchRef.current !== null) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
    }
    setSimRunning(false);
    setSensors((s) => ({ ...s, gpsActive: false, gpsError: null }));

    await requestMotionAndOrientation();

    const parsed = parseManualCoords(insCoordInput) || vehiclePos;
    setVehiclePos(parsed);
    setFollowVehicle(true);
    setNavSource('ins');
    insVelocityMsRef.current = 0;
    lastMotionTimeRef.current = Date.now();

    setInsState((s) => ({
      ...s,
      active: true,
      stepsCount: 0,
      distanceTraveledM: 0,
      estimatedDriftM: 0,
      startedAt: Date.now(),
      track: [[parsed.lng, parsed.lat]],
    }));
  };

  // Trigger a single Dead-Reckoning Step (called by real accelerometer step peak OR "Тест-шаг" button)
  const advanceInsByStep = useCallback((distanceM: number, headingDeg: number, speedKmhOverride?: number) => {
    const curPos = vehiclePosRef.current;
    const nextPos = moveLatLngByBearing(curPos, distanceM, headingDeg);
    setVehiclePos(nextPos);
    setVehicleHeading(headingDeg);

    const estSpeedKmh = speedKmhOverride ?? Math.min(7.5, distanceM * 3.6 * 1.4);
    setCurrentSpeedKmh(estSpeedKmh);

    setInsState((prev) => {
      const nextDist = prev.distanceTraveledM + distanceM;
      // Realistic PDR drift ~2-3% of distance walked (compass jitter + stride variance)
      const drift = nextDist * 0.03;
      return {
        ...prev,
        stepsCount: prev.stepsCount + 1,
        distanceTraveledM: nextDist,
        estimatedDriftM: drift,
        track: [...prev.track.slice(-499), [nextPos.lng, nextPos.lat]],
      };
    });
  }, []);

  // Listen to real DeviceMotion & DeviceOrientation (both GPS+Sensors and GPS-Free INS mode)
  useEffect(() => {
    if (!sensors.motionActive || simRunning) return;

    const handleMotion = (e: DeviceMotionEvent) => {
      const now = Date.now();
      const dt = Math.min(0.2, Math.max(0.01, (now - lastMotionTimeRef.current) / 1000));
      lastMotionTimeRef.current = now;

      const acc = e.acceleration;
      const accG = e.accelerationIncludingGravity;
      const ax = acc?.x ?? 0;
      const ay = acc?.y ?? 0;
      const az = acc?.z ?? (accG?.z ? accG.z - 9.81 : 0);

      const gx = Number((ax / 9.81).toFixed(2));
      const gy = Number((ay / 9.81).toFixed(2));
      const pos = vehiclePosRef.current;
      let speedKmh = currentSpeedRef.current;
      const heading = prevHeadingRef.current;

      // GPS-Free Dead Reckoning (INS)
      if (insStateRef.current.active) {
        if (insStateRef.current.mode === 'pdr') {
          // Pedestrian Dead Reckoning: detect step vertical impulse peaks
          const totalLinMag = Math.sqrt(ax * ax + ay * ay + az * az);
          const rawZMag = accG
            ? Math.abs(
                Math.sqrt(
                  (accG.x ?? 0) ** 2 + (accG.y ?? 0) ** 2 + (accG.z ?? 0) ** 2
                ) - 9.81
              )
            : 0;
          const stepSignal = Math.max(Math.abs(az), totalLinMag * 0.7, rawZMag);

          if (stepSignal > 2.3 && now - lastStepTimeRef.current > 360) {
            lastStepTimeRef.current = now;
            advanceInsByStep(insStateRef.current.stepLengthM, heading);
            speedKmh = currentSpeedRef.current;
          }
        } else {
          // Vehicle Inertial Integration with ZUPT (Zero-Velocity Update)
          const forwardAccel = Math.abs(ay) > 0.35 ? ay : 0;
          if (forwardAccel === 0) {
            insVelocityMsRef.current *= 0.92; // ZUPT dampen drift when stationary
          } else {
            insVelocityMsRef.current = Math.max(
              0,
              Math.min(45, insVelocityMsRef.current + forwardAccel * dt)
            );
          }

          const v = insVelocityMsRef.current;
          speedKmh = v * 3.6;
          if (v > 0.4) {
            const stepM = v * dt;
            const nextPos = moveLatLngByBearing(pos, stepM, heading);
            setVehiclePos(nextPos);
            setInsState((prev) => {
              const elapsedS = prev.startedAt ? (now - prev.startedAt) / 1000 : 0;
              // Double-integration drift grows quadratically with time: ~0.04 * t^1.5
              const drift = Math.max(prev.estimatedDriftM, 0.04 * Math.pow(elapsedS, 1.5));
              return {
                ...prev,
                distanceTraveledM: prev.distanceTraveledM + stepM,
                estimatedDriftM: drift,
                track: [...prev.track.slice(-499), [nextPos.lng, nextPos.lat]],
              };
            });
          }
        }
      }

      updateTelemetryMetrics(
        speedKmh,
        gx,
        gy,
        az,
        currentPitchRef.current,
        currentRollRef.current,
        vehiclePosRef.current,
        heading,
        currentAltitudeRef.current
      );

      if (Math.abs(az) >= potholeThresholdRef.current && speedKmh > 5) {
        registerPothole(
          vehiclePosRef.current.lat,
          vehiclePosRef.current.lng,
          Math.abs(az),
          speedKmh,
          'sensor'
        );
      }
    };

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.beta !== null) setCurrentPitchDeg(Number(e.beta.toFixed(1)));
      if (e.gamma !== null) setCurrentRollDeg(Number(e.gamma.toFixed(1)));

      // iPhone Safari provides true magnetic compass heading via webkitCompassHeading
      const iosHeading = (e as DeviceOrientationEvent & { webkitCompassHeading?: number })
        .webkitCompassHeading;
      let heading: number | null = null;
      if (typeof iosHeading === 'number' && !Number.isNaN(iosHeading)) {
        heading = iosHeading;
      } else if (e.alpha !== null) {
        heading = (360 - e.alpha) % 360;
      }

      if (heading !== null && (insStateRef.current.active || !gpsActiveRef.current)) {
        prevHeadingRef.current = heading;
        setVehicleHeading(heading);
        setInsState((prev) => ({ ...prev, compassHeadingDeg: heading }));
      }
    };

    window.addEventListener('devicemotion', handleMotion);
    window.addEventListener('deviceorientation', handleOrientation);
    return () => {
      window.removeEventListener('devicemotion', handleMotion);
      window.removeEventListener('deviceorientation', handleOrientation);
    };
  }, [
    sensors.motionActive,
    simRunning,
    advanceInsByStep,
    registerPothole,
    updateTelemetryMetrics,
  ]);

  useEffect(() => {
    return () => {
      if (gpsWatchRef.current !== null) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
      }
    };
  }, []);

  // Realistic Drive Simulator along active route
  useEffect(() => {
    if (!simRunning || !route || route.coordinates.length < 2) return;

    const coords = route.coordinates;
    const totalPts = coords.length;
    const targetCruiseKmh =
      route.mode === 'driving' ? 68 : route.mode === 'cycling' ? 27 : 5.5;

    const interval = setInterval(() => {
      const idx = Math.floor(simProgressRef.current);
      if (idx >= totalPts - 1) {
        setSimRunning(false);
        setNavSource('gps');
        setCurrentSpeedKmh(0);
        speakCue('Вы прибыли в пункт назначения');
        return;
      }

      const frac = simProgressRef.current - idx;
      const p1 = { lat: coords[idx][1], lng: coords[idx][0] };
      const p2 = { lat: coords[idx + 1][1], lng: coords[idx + 1][0] };

      const lat = p1.lat + (p2.lat - p1.lat) * frac;
      const lng = p1.lng + (p2.lng - p1.lng) * frac;
      const pos = { lat, lng };
      const bearing = computeBearing(p1, p2);

      const progressRatio = simProgressRef.current / (totalPts - 1);
      let headingDelta = bearing - prevHeadingRef.current;
      if (headingDelta > 180) headingDelta -= 360;
      if (headingDelta < -180) headingDelta += 360;

      const cornerFactor = Math.max(0.42, 1 - Math.abs(headingDelta) / 65);
      const launchFactor = Math.min(1, progressRatio * 12 + 0.08);
      const finishFactor =
        progressRatio > 0.93 ? Math.max(0.15, (1 - progressRatio) * 14) : 1;
      const speedKmh = targetCruiseKmh * cornerFactor * launchFactor * finishFactor;

      const speedMs = speedKmh / 3.6;
      const prevMs = prevSpeedRef.current / 3.6;
      const gy = Math.max(-0.95, Math.min(0.95, (speedMs - prevMs) / 0.22 / 9.81));
      const gx = Math.max(
        -1.15,
        Math.min(1.15, ((headingDelta * Math.PI) / 180) * speedMs * 0.22)
      );

      prevSpeedRef.current = speedKmh;
      prevHeadingRef.current = bearing;

      let altM = currentAltitudeM;
      let slope = 0;
      if (route.elevationProfile.length > 0) {
        const eleIdx = Math.min(
          route.elevationProfile.length - 1,
          Math.floor(progressRatio * (route.elevationProfile.length - 1))
        );
        altM = route.elevationProfile[eleIdx].elevationM;
        slope = route.elevationProfile[eleIdx].slopePercent;
      }
      setCurrentSlopePercent(slope);

      const hitBump = Math.random() < 0.035 && speedKmh > 12;
      const gz = hitBump
        ? (potholeThresholdRef.current + 1.2 + Math.random() * 4.5) *
          (Math.random() > 0.5 ? 1 : -1)
        : (Math.random() - 0.5) * 1.4;

      const rollDeg = gx * 24;
      const pitchDeg = slope * 0.65 - gy * 4;

      setVehiclePos(pos);
      setVehicleHeading(bearing);

      updateTelemetryMetrics(speedKmh, gx, gy, gz, pitchDeg, rollDeg, pos, bearing, altM);

      if (hitBump && Math.abs(gz) >= potholeThresholdRef.current) {
        registerPothole(lat, lng, Math.abs(gz), speedKmh, 'sim');
      }

      const segM = Math.max(2, haversineMeters(p1, p2));
      const stepDistM = Math.max(1.5, speedMs * 0.22);
      simProgressRef.current += stepDistM / segM;

      setRemainingDistanceM(Math.max(0, route.distanceM * (1 - progressRatio)));
      if (route.steps.length > 0) {
        let bestStep = activeStepIndex;
        let minStepDist = Infinity;
        for (let sIdx = activeStepIndex; sIdx < route.steps.length; sIdx++) {
          const d = haversineMeters(pos, route.steps[sIdx].location);
          if (d < minStepDist) {
            minStepDist = d;
            bestStep = sIdx;
          }
          if (d < 35 && sIdx + 1 < route.steps.length) {
            bestStep = sIdx + 1;
            break;
          }
        }
        setActiveStepIndex(bestStep);
        const targetStep = route.steps[bestStep];
        if (targetStep) {
          const dToNext = haversineMeters(pos, targetStep.location);
          setDistanceToStepM(dToNext);
          if (bestStep !== lastSpokenStepRef.current && dToNext < 220) {
            lastSpokenStepRef.current = bestStep;
            speakCue(
              `Через ${Math.round(dToNext / 10) * 10} метров: ${targetStep.instruction}`
            );
          }
        }
      }
    }, 220);

    return () => clearInterval(interval);
  }, [
    simRunning,
    route,
    activeStepIndex,
    currentAltitudeM,
    registerPothole,
    speakCue,
    updateTelemetryMetrics,
  ]);

  const handleMapClick = useCallback(
