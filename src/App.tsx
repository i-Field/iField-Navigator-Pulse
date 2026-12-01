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
async (coords: LatLng) => {
      if (!pickTarget) return;
      const target = pickTarget;
      setPickTarget(null);

      if (target === 'ins_start') {
        setInsCoordInput(`${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`);
        setVehiclePos(coords);
        setInsState((s) => ({
          ...s,
          stepsCount: 0,
          distanceTraveledM: 0,
          estimatedDriftM: 0,
          track: [[coords.lng, coords.lat]],
        }));
        return;
      }

      const place = await reverseGeocode(coords.lat, coords.lng);
      if (target === 'origin') {
        setOrigin(place);
        setOriginInput(place.name);
      } else {
        setDestination(place);
        setDestInput(place.name);
      }
    },
    [pickTarget]
  );

  const handleUseCenterCoords = useCallback((coords: LatLng) => {
    setInsCoordInput(`${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`);
    setVehiclePos(coords);
    if (insStateRef.current.active) {
      setInsState((s) => ({
        ...s,
        stepsCount: 0,
        distanceTraveledM: 0,
        estimatedDriftM: 0,
        track: [[coords.lng, coords.lat]],
      }));
    } else {
      setOrigin({
        lat: coords.lat,
        lng: coords.lng,
        name: `Точка (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
      });
      setOriginInput(`${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}`);
    }
  }, []);

  const handleSelectSearchPlace = (place: PlacePoint) => {
    if (searchingFor === 'origin') {
      setOrigin(place);
      setOriginInput(place.name);
    } else if (searchingFor === 'destination') {
      setDestination(place);
      setDestInput(place.name);
    }
    setSearchingFor(null);
    setSearchResults([]);
  };

  const handleSearchPoi = async (cat: PoiCategory) => {
    const center = destination || vehiclePos;
    setPoiLoading(true);
    try {
      const results = await fetchNearbyPois(center.lat, center.lng, cat);
      setPois(results);
    } finally {
      setPoiLoading(false);
    }
  };

  const handleSelectPoiAsDestination = useCallback((poi: PoiPlace) => {
    setDestination({ lat: poi.lat, lng: poi.lng, name: poi.name });
    setDestInput(poi.name);
  }, []);

  const handleStartSimulation = () => {
    if (!route) return;
    if (simRunning) {
      setSimRunning(false);
      setNavSource('gps');
      setCurrentSpeedKmh(0);
      return;
    }
    setInsState((s) => ({ ...s, active: false }));
    setNavSource('sim');
    simProgressRef.current = 0;
    prevSpeedRef.current = 0;
    lastSpokenStepRef.current = -1;
    setActiveStepIndex(0);
    setAccelTimer({
      status: 'armed',
      startTime: null,
      time0to60: null,
      time0to100: null,
      maxSpeedKmh: 0,
      peakAccelG: 0,
      peakBrakeG: 0,
      peakLatG: 0,
    });
    setFollowVehicle(true);
    setSimRunning(true);
    if (route.steps[0]) {
      speakCue(route.steps[0].instruction);
    }
  };

  const handleArmAccelTimer = () => {
    setAccelTimer({
      status: 'armed',
      startTime: null,
      time0to60: null,
      time0to100: null,
      maxSpeedKmh: 0,
      peakAccelG: 0,
      peakBrakeG: 0,
      peakLatG: 0,
    });
  };

  const nextStep = useMemo(() => {
    if (!route || route.steps.length === 0) return null;
    return route.steps[Math.min(activeStepIndex, route.steps.length - 1)];
  }, [route, activeStepIndex]);

  const handleToggleCameras = useCallback(async () => {
    const next = !camerasEnabled;
    setCamerasEnabled(next);
    if (next) {
      const center = destination || vehiclePosRef.current;
      const cams = await fetchOsmSpeedCameras(center.lat, center.lng, 6000);
      setCameras(cams);
    }
  }, [camerasEnabled, destination]);

  return (
    <div className="min-h-[100dvh] h-[100dvh] flex flex-col bg-slate-50 dark:bg-[#060907] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top Bar Contract: 3 zones */}
      <header className="h-14 shrink-0 px-4 lg:px-6 border-b border-slate-200 dark:border-emerald-950/80 bg-white dark:bg-[#0B110D] flex items-center justify-between gap-4 lg:gap-8 z-20">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('navigation');
          }}
          className="text-sm sm:text-base lg:text-lg font-bold tracking-tight text-slate-900 dark:text-emerald-400 whitespace-nowrap shrink-0 truncate"
        >
          iField Navigator Pulse
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('navigation')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 border-b-2 ${
              activeTab === 'navigation'
                ? 'border-emerald-500 text-slate-900 dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Навигатор и INS
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('telemetry')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 border-b-2 ${
              activeTab === 'telemetry'
                ? 'border-emerald-500 text-slate-900 dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Телеметрия и ямы
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('elevation')}
            className={`whitespace-nowrap shrink-0 transition-colors py-1 border-b-2 ${
              activeTab === 'elevation'
                ? 'border-emerald-500 text-slate-900 dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Рельеф и ветер
          </button>
          <button
            type="button"
            onClick={() => setHudOpen(true)}
            className="whitespace-nowrap shrink-0 text-slate-500 dark:text-slate-400 hover:text-emerald-400 transition-colors py-1"
          >
            HUD-проекция
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={enableGpsAndSensors}
            className={`min-h-[38px] px-3 sm:px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              sensors.gpsActive || sensors.motionActive
                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                : 'bg-emerald-600 text-white hover:bg-emerald-500'
            }`}
          >
            {sensors.gpsActive
              ? 'GPS + Датчики'
              : sensors.motionActive
              ? 'Датчики: Вкл'
              : 'Включить GPS'}
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Left Tactical Instrument Console */}
        <aside
          className={`w-full lg:w-[415px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-emerald-950/80 bg-white dark:bg-[#0B110D] flex flex-col min-h-0 transition-all ${
            mobilePanelCollapsed ? 'max-h-[48px] lg:max-h-none' : 'max-h-[48dvh] lg:max-h-none'
          }`}
        >
          {/* Status & Action Ribbon */}
          <div className="px-4 py-2 border-b border-slate-200 dark:border-emerald-950/80 flex items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-2 font-mono tabular-nums min-w-0">
              <span
                className={`truncate ${
                  navSource === 'sim' && simRunning
                    ? 'text-cyan-400 font-semibold'
                    : insState.active
                    ? 'text-amber-400 font-semibold'
                    : sensors.gpsActive
                    ? 'text-emerald-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {simRunning
                  ? '● Тест-драйв'
                  : insState.active
                  ? '● Без GPS (INS)'
                  : sensors.gpsActive
                  ? `● GPS ±${sensors.gpsAccuracyM ?? 0} м`
                  : 'Ожидание GPS'}
              </span>
              <span className="text-slate-500">·</span>
              <span className="font-bold text-slate-900 dark:text-white whitespace-nowrap">
                {Math.round(currentSpeedKmh)} км/ч
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleStartSimulation}
                disabled={!route}
                className={`min-h-[30px] inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  simRunning
                    ? 'bg-rose-500/15 text-rose-400 border border-rose-500/40'
                    : 'bg-slate-100 dark:bg-[#111A14] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-emerald-900/60 hover:border-emerald-500'
                }`}
              >
                {simRunning ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{simRunning ? 'Стоп' : 'Тест'}</span>
              </button>

              <button
                type="button"
                onClick={() => setProModalOpen(true)}
                aria-label="Telegram Stars Pro"
                title="Pro-доступ за Telegram Stars"
                className={`min-h-[30px] inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                  tgContext.isPro
                    ? 'border-emerald-500/60 text-emerald-400 bg-emerald-500/10'
                    : 'border-amber-500/40 text-amber-400 bg-amber-500/10 hover:bg-amber-500/20'
                }`}
              >
                <Star className="w-3 h-3" />
                <span>{tgContext.isPro ? 'Pro' : 'Stars'}</span>
              </button>

              <button
                type="button"
                onClick={() => setVoiceEnabled((v) => !v)}
                aria-label="Голосовые подсказки"
                className={`min-h-[30px] min-w-[30px] flex items-center justify-center rounded-md border transition-colors ${
                  voiceEnabled
                    ? 'border-emerald-500/50 text-emerald-400 bg-emerald-500/10'
                    : 'border-slate-200 dark:border-emerald-900/60 text-slate-400'
                }`}
              >
                {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => setMobilePanelCollapsed((c) => !c)}
                aria-label="Свернуть или развернуть панель"
                className="lg:hidden min-h-[30px] min-w-[30px] flex items-center justify-center rounded-md border border-slate-200 dark:border-emerald-900/60 text-slate-400 hover:text-white"
              >
                {mobilePanelCollapsed ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronUp className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Scrollable Console Body */}
          <div
            className={`flex-1 overflow-y-auto cockpit-scroll p-4 space-y-4 ${
              mobilePanelCollapsed ? 'hidden lg:block' : 'block'
            }`}
          >
            {activeTab === 'navigation' && (
              <div className="space-y-4">
                {/* GPS-Free Inertial Dead Reckoning Card (INS) */}
                <div className="rounded-lg border border-slate-200 dark:border-emerald-900/60 bg-slate-50 dark:bg-[#101913] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-emerald-300">
                      <Compass className="w-4 h-4 text-amber-400" />
                      <span>Навигация без GPS (Датчики INS)</span>
                    </div>
                    <button
                      type="button"
                      onClick={toggleInsMode}
                      className={`min-h-[30px] px-2.5 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        insState.active
                          ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500'
                      }`}
                    >
                      {insState.active ? 'Выключить INS' : 'Запустить без GPS'}
                    </button>
                  </div>

                  {/* Manual Starting Coordinates Input */}
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={insCoordInput}
                      onChange={(e) => setInsCoordInput(e.target.value)}
                      placeholder="Широта, Долгота (напр. 55.7099, 37.5425)"
                      className="flex-1 h-9 px-2.5 rounded bg-white dark:bg-[#080D0A] border border-slate-200 dark:border-emerald-900/60 text-xs font-mono tabular-nums focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setPickTarget((cur) => (cur === 'ins_start' ? null : 'ins_start'))
                      }
                      title="Указать свою точку старта на карте"
                      className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded border transition-colors ${
                        pickTarget === 'ins_start'
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-white dark:bg-[#080D0A] border-slate-200 dark:border-emerald-900/60 text-slate-400 hover:text-emerald-400'
                      }`}
                    >
                      <Crosshair className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Mode Switch: PDR Steps vs Vehicle ZUPT */}
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-slate-200/70 dark:bg-[#080D0A] border border-slate-200 dark:border-emerald-950">
                    {(
                      [
                        { id: 'pdr', label: 'Пешком (Шаги + Компас)' },
                        { id: 'vehicle', label: 'Авто (Инерция ZUPT)' },
                      ] as Array<{ id: InsMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setInsState((s) => ({ ...s, mode: m.id }))}
                        className={`py-1.5 px-2 rounded text-[11px] font-medium transition-colors ${
                          insState.mode === m.id
                            ? 'bg-emerald-500 text-slate-950 font-semibold'
                            : 'text-slate-500 dark:text-slate-400 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {insState.mode === 'pdr' && (
                    <div className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Длина шага:
                      </span>
                      <input
                        type="range"
                        min={0.55}
                        max={0.95}
                        step={0.05}
                        value={insState.stepLengthM}
                        onChange={(e) =>
                          setInsState((s) => ({
                            ...s,
                            stepLengthM: parseFloat(e.target.value),
                          }))
                        }
                        className="flex-1 accent-emerald-500"
                      />
                      <span className="font-mono tabular-nums text-emerald-400">
                        {insState.stepLengthM.toFixed(2)} м
                      </span>
                    </div>
                  )}

                  {insState.active && (
                    <div className="pt-2 border-t border-slate-200 dark:border-emerald-950 space-y-2">
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <div className="text-[10px] text-slate-500">Шаги / Путь</div>
                          <div className="font-mono font-bold tabular-nums text-emerald-400">
                            {insState.stepsCount} · {insState.distanceTraveledM.toFixed(1)} м
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Компас</div>
                          <div className="font-mono font-bold tabular-nums text-white">
                            {Math.round(insState.compassHeadingDeg ?? vehicleHeading)}°
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Дрейф ~</div>
                          <div className="font-mono font-bold tabular-nums text-amber-400">
                            ±{insState.estimatedDriftM.toFixed(1)} м
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            advanceInsByStep(
                              insState.stepLengthM * 5,
                              insState.compassHeadingDeg ?? vehicleHeading,
                              5.2
                            )
                          }
                          className="flex-1 py-1.5 px-2 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-medium hover:bg-emerald-500 hover:text-slate-950 transition-colors"
                        >
                          Тест +5 шагов по азимуту
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const parsed = parseManualCoords(insCoordInput) || vehiclePos;
                            setVehiclePos(parsed);
                            setInsState((s) => ({
                              ...s,
                              stepsCount: 0,
                              distanceTraveledM: 0,
                              estimatedDriftM: 0,
                              track: [[parsed.lng, parsed.lat]],
                            }));
                          }}
                          className="p-1.5 rounded border border-slate-700 text-slate-300 hover:border-amber-400"
                          title="Сбросить INS-трек"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Travel Mode Segmented Control */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#101913] border border-slate-200 dark:border-emerald-900/60">
                  {(
                    [
                      { id: 'driving', label: 'Авто', icon: Car },
                      { id: 'cycling', label: 'Вело', icon: Bike },
                      { id: 'walking', label: 'Пешком', icon: Footprints },
                    ] as const
                  ).map((m) => {
                    const Icon = m.icon;
                    const active = travelMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setTravelMode(m.id)}
                        className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-emerald-500 text-slate-950 font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Origin & Destination Inputs */}
                <div className="space-y-2 relative">
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <MapPin className="w-3.5 h-3.5 text-emerald-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={originInput}
                        onFocus={() => setSearchingFor('origin')}
                        onChange={(e) => {
                          setSearchingFor('origin');
                          setOriginInput(e.target.value);
                        }}
                        placeholder="Откуда (адрес или место)..."
                        className="w-full h-10 pl-8 pr-3 rounded-lg text-xs bg-slate-50 dark:bg-[#080D0A] border border-slate-200 dark:border-emerald-900/60 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPickTarget((cur) => (cur === 'origin' ? null : 'origin'))
                      }
                      title="Выбрать точку старта на карте"
                      className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border transition-colors ${
                        pickTarget === 'origin'
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-slate-50 dark:bg-[#080D0A] border-slate-200 dark:border-emerald-900/60 text-slate-400 hover:text-emerald-400'
                      }`}
                    >
                      <Crosshair className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-amber-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={destInput}
                        onFocus={() => setSearchingFor('destination')}
                        onChange={(e) => {
                          setSearchingFor('destination');
                          setDestInput(e.target.value);
                        }}
                        placeholder="Куда (город, объект)..."
                        className="w-full h-10 pl-8 pr-3 rounded-lg text-xs bg-slate-50 dark:bg-[#080D0A] border border-slate-200 dark:border-emerald-900/60 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPickTarget((cur) =>
                          cur === 'destination' ? null : 'destination'
                        )
                      }
                      title="Выбрать цель на карте"
                      className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border transition-colors ${
                        pickTarget === 'destination'
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-slate-50 dark:bg-[#080D0A] border-slate-200 dark:border-emerald-900/60 text-slate-400 hover:text-amber-400'
                      }`}
                    >
                      <Crosshair className="w-4 h-4" />
                    </button>
                  </div>

                  {searchingFor && searchResults.length > 0 && (
                    <div className="absolute left-0 right-0 top-[88px] z-30 rounded-lg border border-slate-200 dark:border-emerald-800 bg-white dark:bg-[#0B110D] shadow-xl divide-y divide-slate-200 dark:divide-emerald-950 max-h-52 overflow-y-auto">
                      {searchResults.map((item, idx) => (
                        <button
                          key={`${item.lat}-${item.lng}-${idx}`}
                          type="button"
                          onClick={() => handleSelectSearchPlace(item)}
                          className="w-full text-left px-3 py-2.5 hover:bg-slate-100 dark:hover:bg-[#132018] transition-colors"
                        >
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {item.name}
                          </div>
                          {item.subtitle && (
                            <div className="text-[11px] text-slate-500 truncate">
                              {item.subtitle}
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Quick Presets */}
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_ROUTES.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setOrigin(preset.origin);
                        setDestination(preset.destination);
                        setOriginInput(preset.origin.name);
                        setDestInput(preset.destination.name);
                        setSearchingFor(null);
                      }}
                      className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-[#101913] border border-slate-200 dark:border-emerald-900/60 text-slate-700 dark:text-slate-300 hover:border-emerald-500 transition-colors"
                    >
                      {preset.label.split(':')[0]}
                    </button>
                  ))}
                </div>

                {routeLoading && (
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-emerald-900/60 text-xs text-slate-500">
                    Расчёт маршрута и профиля высот...
                  </div>
                )}

                {routeError && (
                  <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-400">
                    {routeError}
                  </div>
                )}

                {(sensors.gpsError || sensors.motionError) && (
                  <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-300">
                    {sensors.gpsError || sensors.motionError}
                  </div>
                )}

                {route && !routeLoading && (
                  <div className="rounded-lg border border-slate-200 dark:border-emerald-900/60 bg-slate-50 dark:bg-[#101913] p-3 space-y-3">
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Дистанция</div>
                        <div className="font-mono font-bold tabular-nums text-base text-slate-900 dark:text-white">
                          {formatDistance(remainingDistanceM ?? route.distanceM)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Время</div>
                        <div className="font-mono font-bold tabular-nums text-base text-emerald-400">
                          {formatDuration(route.durationS)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Набор</div>
                        <div className="font-mono font-bold tabular-nums text-sm text-amber-400">
                          +{route.totalAscentM} м
                        </div>
                      </div>
                    </div>

                    {nextStep && (
                      <div className="pt-2.5 border-t border-slate-200 dark:border-emerald-950">
                        <div className="flex items-center justify-between text-[11px] text-emerald-400 font-mono tabular-nums">
                          <span>Следующий манёвр</span>
                          <span>
                            {distanceToStepM !== null
                              ? formatDistance(distanceToStepM)
                              : formatDistance(nextStep.distanceM)}
                          </span>
                        </div>
                        <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                          {nextStep.instruction}
                        </div>
                      </div>
                    )}

                    <div className="max-h-36 overflow-y-auto cockpit-scroll divide-y divide-slate-200 dark:divide-emerald-950 pt-1">
                      {route.steps.slice(0, 12).map((step, i) => (
                        <div
                          key={i}
                          className={`py-1.5 flex items-center justify-between gap-2 text-xs ${
                            i === activeStepIndex
                              ? 'text-emerald-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <span className="truncate">{step.instruction}</span>
                          <span className="font-mono text-[11px] tabular-nums shrink-0">
                            {formatDistance(step.distanceM)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'telemetry' && (
              <div className="space-y-5">
                <GMeterGauge
                  gx={currentGx}
                  gy={currentGy}
                  peakLatG={accelTimer.peakLatG}
                  peakAccelG={accelTimer.peakAccelG}
                  peakBrakeG={accelTimer.peakBrakeG}
                  pitchDeg={currentPitchDeg}
                  rollDeg={currentRollDeg}
                  trail={gTrail}
                />
                <div className="pt-3 border-t border-slate-200 dark:border-emerald-950">
                  <TelemetryCharts
                    samples={samples}
                    potholes={potholes}
                    accelTimer={accelTimer}
                    potholeThreshold={potholeThreshold}
                    onChangeThreshold={setPotholeThreshold}
                    onManualPothole={() =>
                      registerPothole(
                        vehiclePos.lat,
                        vehiclePos.lng,
                        potholeThreshold + 1.5,
                        currentSpeedKmh,
                        'manual'
                      )
                    }
                    onArmAccelTimer={handleArmAccelTimer}
                    onExportCsv={() => exportTelemetryCsv(samples, potholes)}
                    onExportGpx={() =>
                      exportTrackGpx(
                        samples,
                        `${origin?.name || 'Start'} - ${destination?.name || 'Finish'}`
                      )
                    }
                  />
                </div>
              </div>
            )}

            {activeTab === 'elevation' && (
              <ElevationWeatherPanel
                route={route}
                weather={weather}
                weatherLoading={weatherLoading}
                vehicleHeading={vehicleHeading}
                pois={pois}
                poiLoading={poiLoading}
                onSearchPoi={handleSearchPoi}
                onSelectPoiAsDestination={handleSelectPoiAsDestination}
              />
            )}
          </div>
        </aside>

        {/* Main Tactical Map Viewport */}
        <main className="flex-1 min-h-0 relative flex flex-col">
          <div className="flex-1 min-h-0 relative">
            <MapStage
              origin={origin}
              destination={destination}
              route={route}
              insTrack={insState.track}
              vehiclePos={vehiclePos}
              vehicleHeading={vehicleHeading}
              potholes={potholes}
              pois={pois}
              cameras={cameras}
              camerasEnabled={camerasEnabled}
              is3D={is3D}
              followVehicle={followVehicle}
              mapLayer={mapLayer}
              pickTarget={pickTarget}
              onChangeMapLayer={setMapLayer}
              onToggleCameras={handleToggleCameras}
              onMapClick={handleMapClick}
              onUseCenterCoords={handleUseCenterCoords}
              onSelectPoiAsDestination={handleSelectPoiAsDestination}
              onFocusToggle3D={() => setIs3D((v) => !v)}
              onFocusToggleFollow={() => setFollowVehicle((v) => !v)}
              onRecenter={() => setFollowVehicle(true)}
            />

            {recentPothole && (
              <div className="absolute top-20 left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-lg bg-[#0B110D]/95 border border-amber-500 text-amber-300 text-xs font-semibold shadow-xl backdrop-blur-md whitespace-nowrap">
                Зафиксирована неровность: {recentPothole.peakDeltaMs2.toFixed(1)} м/с²
              </div>
            )}
          </div>

          {/* Desktop Tactical Telemetry Ribbon Below Map */}
          <div className="hidden lg:grid grid-cols-5 gap-4 px-5 py-2.5 border-t border-slate-200 dark:border-emerald-950/80 bg-white dark:bg-[#0B110D] text-xs">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Скорость</div>
              <div className="font-mono font-bold tabular-nums text-sm text-emerald-400">
                {Math.round(currentSpeedKmh)} км/ч
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Азимут / Д.У.</div>
              <div className="font-mono font-bold tabular-nums text-sm">
                {String(Math.round(vehicleHeading)).padStart(3, '0')}° · {degToMils(vehicleHeading)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Высота / Уклон</div>
              <div className="font-mono font-bold tabular-nums text-sm">
                {Math.round(currentAltitudeM)} м ·{' '}
                {currentSlopePercent > 0
                  ? `+${currentSlopePercent.toFixed(1)}`
                  : currentSlopePercent.toFixed(1)}
                %
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Ямы / Шаги INS</div>
              <div className="font-mono font-bold tabular-nums text-sm text-amber-400">
                {potholes.length} · {insState.stepsCount} ш.
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setHudOpen(true)}
                className="px-3 py-1.5 rounded-md bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 transition-colors whitespace-nowrap"
              >
                Открыть HUD
              </button>
            </div>
          </div>
        </main>
      </div>

      {/* Mobile Bottom Ergonomic Thumb Navigation */}
      <nav className="md:hidden shrink-0 h-14 border-t border-slate-200 dark:border-emerald-950 bg-white/95 dark:bg-[#0B110D]/95 backdrop-blur-md grid grid-cols-4 items-center z-30">
        <button
          type="button"
          onClick={() => setActiveTab('navigation')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'navigation'
              ? 'text-emerald-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Navigation className="w-4 h-4" />
          <span>Навигатор</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('telemetry')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'telemetry'
              ? 'text-emerald-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Activity className="w-4 h-4" />
          <span>Телеметрия</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('elevation')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            activeTab === 'elevation'
              ? 'text-emerald-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Radio className="w-4 h-4" />
          <span>Рельеф</span>
        </button>
        <button
          type="button"
          onClick={() => setHudOpen(true)}
          className="h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-400"
        >
          <Satellite className="w-4 h-4" />
          <span>HUD</span>
        </button>
      </nav>

      {/* Fullscreen HUD Projection Mode */}
      {hudOpen && (
        <HudOverlay
          speedKmh={currentSpeedKmh}
          headingDeg={vehicleHeading}
          gx={currentGx}
          gy={currentGy}
          slopePercent={currentSlopePercent}
          nextStep={nextStep}
          distanceToStepM={distanceToStepM}
          remainingDistanceM={remainingDistanceM}
          recentPothole={recentPothole}
          onClose={() => setHudOpen(false)}
        />
      )}

      {/* Telegram Stars Pro Modal */}
      {proModalOpen && (
        <ProModal
          tgContext={tgContext}
          workerApiUrl={workerApiUrl}
          onUnlockedPro={() => setTgContext((prev) => ({ ...prev, isPro: true }))}
          onClose={() => setProModalOpen(false)}
        />
      )}
    </div>
  );
}
