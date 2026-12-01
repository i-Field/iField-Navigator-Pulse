export type TravelMode = 'driving' | 'cycling' | 'walking';

export type WorkspaceTab = 'navigation' | 'telemetry' | 'elevation';

export type MapLayerStyle = 'tactical' | 'satellite' | 'terrain' | 'day';

export type NavSourceMode = 'gps' | 'ins' | 'sim';

export type InsMode = 'pdr' | 'vehicle';

export interface InsState {
  active: boolean;
  mode: InsMode;
  stepLengthM: number;
  stepsCount: number;
  distanceTraveledM: number;
  estimatedDriftM: number;
  compassHeadingDeg: number | null;
  startedAt: number | null;
  track: [number, number][]; // [lng, lat]
}

export type PoiCategory = 'fuel' | 'cafe' | 'bike_water' | 'viewpoint';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface PlacePoint extends LatLng {
  name: string;
  subtitle?: string;
}

export interface RouteStep {
  instruction: string;
  streetName: string;
  distanceM: number;
  durationS: number;
  maneuverType: string;
  maneuverModifier?: string;
  location: LatLng;
}

export interface ElevationSample {
  distanceKm: number;
  elevationM: number;
  slopePercent: number;
  lat: number;
  lng: number;
}

export interface ComputedRoute {
  mode: TravelMode;
  coordinates: [number, number][]; // [lng, lat]
  distanceM: number;
  durationS: number;
  steps: RouteStep[];
  elevationProfile: ElevationSample[];
  totalAscentM: number;
  totalDescentM: number;
  maxSlopePercent: number;
  minElevationM: number;
  maxElevationM: number;
}

export interface WeatherData {
  temperatureC: number;
  windSpeedMs: number;
  windDirectionDeg: number;
  weatherCode: number;
  weatherLabel: string;
  visibilityM: number;
  precipitationMm: number;
}

export interface TelemetrySample {
  timestamp: number;
  lat: number;
  lng: number;
  speedKmh: number;
  altitudeM: number;
  headingDeg: number;
  gx: number; // lateral G (+ right, - left)
  gy: number; // longitudinal G (+ accel, - brake)
  gz: number; // vertical delta (m/s^2)
  roughness: number; // 0..100 road roughness index
  pitchDeg: number;
  rollDeg: number;
}

export interface PotholeEvent {
  id: string;
  lat: number;
  lng: number;
  timestamp: number;
  severity: 'moderate' | 'severe';
  peakDeltaMs2: number;
  speedKmh: number;
  source: 'sensor' | 'manual' | 'sim';
}

export interface PoiPlace {
  id: string;
  name: string;
  category: PoiCategory;
  lat: number;
  lng: number;
  distanceM?: number;
}

export interface AccelTimerState {
  status: 'idle' | 'armed' | 'running' | 'finished';
  startTime: number | null;
  time0to60: number | null;
  time0to100: number | null;
  maxSpeedKmh: number;
  peakAccelG: number;
  peakBrakeG: number;
  peakLatG: number;
}

export interface SensorPermissions {
  gpsActive: boolean;
  gpsAccuracyM: number | null;
  gpsError: string | null;
  motionActive: boolean;
  motionNeedsIosPrompt: boolean;
  motionError: string | null;
}

export interface RoadCamera {
  id: string;
  lat: number;
  lng: number;
  maxspeed?: string;
  label: string;
}

export interface TelegramUserContext {
  isTelegram: boolean;
  userId?: number;
  username?: string;
  firstName?: string;
  initData?: string;
  isPro: boolean;
}
