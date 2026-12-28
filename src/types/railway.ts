export type TrainCategory =
  | 'vande_bharat'
  | 'rajdhani'
  | 'shatabdi'
  | 'express'
  | 'passenger'
  | 'suburban'
  | 'special';

export type CameraMode =
  | 'chase'
  | 'front'
  | 'window'
  | 'side'
  | 'orbit'
  | 'aerial'
  | 'map';

export type AtmosphereMode = 'auto' | 'dawn' | 'day' | 'dusk' | 'night';

export type DataSource = 'LIVE' | 'ESTIMATED' | 'DEMO';

export interface Station {
  code: string;
  name: string;
  city: string;
  state: string;
  zone: string;
  lat: number;
  lng: number;
  platforms: number;
  major?: boolean;
}

export interface TrainStop {
  code: string;
  name: string;
  lat: number;
  lng: number;
  /** Scheduled arrival in minutes from journey day-0 00:00 IST (null for origin) */
  arrMin: number | null;
  /** Scheduled departure in minutes from journey day-0 00:00 IST (null for destination) */
  depMin: number | null;
  /** Distance from origin in km */
  distKm: number;
  /** Platform number */
  pf: number;
  /** Day index (1, 2, 3...) */
  day: number;
}

export type LocoType = 'WAP-7' | 'WAP-5' | 'VB-SET' | 'WDG-4D' | 'EMU';

export interface TrainDef {
  number: string;
  name: string;
  shortName: string;
  category: TrainCategory;
  loco: LocoType;
  maxSpeedKmh: number;
  runDays: number[]; // 0=Sun..6=Sat
  zone: string;
  pantry: boolean;
  coaches: string[];
  stops: TrainStop[];
}

export interface LiveTrainSnapshot {
  train: TrainDef;
  source: DataSource;
  sourceNote: string;
  /** Current position along route [0..1] by distance */
  progress: number;
  /** Interpolated GPS position */
  lat: number;
  lng: number;
  /** Bearing in degrees clockwise from North */
  heading: number;
  /** Current instantaneous speed in km/h */
  speedKmh: number;
  /** Delay in minutes (0 = on time, >0 = late) */
  delayMin: number;
  /** True if currently halted at a station */
  atStation: boolean;
  /** True if braking/approaching a station within 2.5km */
  approachingStation: boolean;
  /** Distance to next station in km */
  distToNextKm: number;
  /** Distance from previous station in km */
  distFromPrevKm: number;
  /** Distance covered in km */
  distCoveredKm: number;
  totalDistKm: number;
  /** Previous/current stop index */
  prevStopIndex: number;
  /** Next stop index */
  nextStopIndex: number;
  prevStop: TrainStop;
  nextStop: TrainStop;
  /** Scheduled ETA string HH:MM */
  nextEtaScheduled: string;
  /** Live ETA string HH:MM (including delay) */
  nextEtaLive: string;
  /** Status text like "On Time" or "12 min late" */
  delayLabel: string;
  /** Signal aspect ahead */
  signalAspect: 'green' | 'double-yellow' | 'yellow' | 'red';
  /** Current IST clock string HH:MM */
  istClock: string;
  /** Current minute of day IST [0..1440) */
  istMinute: number;
  /** Journey elapsed minutes */
  elapsedMin: number;
  /** Total journey duration minutes */
  totalDurationMin: number;
}

export interface PassengerStatus {
  number: number;
  bookingStatus: string;
  currentStatus: string;
  coach?: string;
  berth?: string;
  berthType?: string;
  prediction?: string;
}

export interface PNRResult {
  pnr: string;
  source: DataSource;
  sourceNote: string;
  trainNumber: string;
  trainName: string;
  doj: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  departureTime: string;
  arrivalTime: string;
  travelClass: string;
  quota: string;
  chartStatus: 'Chart Prepared' | 'Chart Not Prepared';
  platform: number;
  passengers: PassengerStatus[];
  fare?: number;
}

export interface BetweenTrainResult {
  train: TrainDef;
  fromStop: TrainStop;
  toStop: TrainStop;
  durationMin: number;
  distanceKm: number;
  live: LiveTrainSnapshot;
}

export interface CategoryMeta {
  id: TrainCategory;
  label: string;
  shortLabel: string;
  color: string;
  glow: string;
  badgeBg: string;
  badgeText: string;
}

export const CATEGORY_META: Record<TrainCategory, CategoryMeta> = {
  vande_bharat: {
    id: 'vande_bharat',
    label: 'Vande Bharat',
    shortLabel: 'VB',
    color: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.55)',
    badgeBg: 'rgba(14, 165, 233, 0.2)',
    badgeText: '#7dd3fc',
  },
  rajdhani: {
    id: 'rajdhani',
    label: 'Rajdhani',
    shortLabel: 'RAJ',
    color: '#f43f5e',
    glow: 'rgba(244, 63, 94, 0.55)',
    badgeBg: 'rgba(244, 63, 94, 0.2)',
    badgeText: '#fda4af',
  },
  shatabdi: {
    id: 'shatabdi',
    label: 'Shatabdi',
    shortLabel: 'SHAT',
    color: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.55)',
    badgeBg: 'rgba(245, 158, 11, 0.2)',
    badgeText: '#fde68a',
  },
  express: {
    id: 'express',
    label: 'Express',
    shortLabel: 'EXP',
    color: '#60a5fa',
    glow: 'rgba(96, 165, 250, 0.55)',
    badgeBg: 'rgba(59, 130, 246, 0.2)',
    badgeText: '#bfdbfe',
  },
  passenger: {
    id: 'passenger',
    label: 'Passenger',
    shortLabel: 'PASS',
    color: '#34d399',
    glow: 'rgba(52, 211, 153, 0.55)',
    badgeBg: 'rgba(16, 185, 129, 0.2)',
    badgeText: '#a7f3d0',
  },
  suburban: {
    id: 'suburban',
    label: 'Suburban',
    shortLabel: 'EMU',
    color: '#a78bfa',
    glow: 'rgba(167, 139, 250, 0.55)',
    badgeBg: 'rgba(139, 92, 246, 0.2)',
    badgeText: '#ddd6fe',
  },
  special: {
    id: 'special',
    label: 'Special',
    shortLabel: 'SPL',
    color: '#fb923c',
    glow: 'rgba(251, 146, 60, 0.55)',
    badgeBg: 'rgba(249, 115, 22, 0.2)',
    badgeText: '#fed7aa',
  },
};

export const CATEGORY_LIST: TrainCategory[] = [
  'vande_bharat',
  'rajdhani',
  'shatabdi',
  'express',
  'passenger',
  'suburban',
  'special',
];
