export type MapStyleMode = 'satellite' | 'radar' | 'street';

export type CameraMode =
  | 'chase'
  | 'front'
  | 'side'
  | 'orbit'
  | 'aerial'
  | 'closeup'
  | 'map';

export type TrainClassGroup =
  | 'vande_bharat'
  | 'rajdhani'
  | 'shatabdi'
  | 'superfast'
  | 'express'
  | 'passenger'
  | 'suburban'
  | 'special'
  | 'other';

/**
 * Compact live train row returned by GET /api/v1/live/map
 * Columns: [trainNo, typeId, dayOffset, lat, lng, bearing, delayMins, departed, isLive, curStn, curKm, nextStn, nextKm, speed]
 */
export interface LiveMapTrain {
  trainNo: string;
  typeId: number;
  dayOffset: number;
  lat: number;
  lng: number;
  bearing: number;
  delayMins: number;
  departed: boolean;
  isLive: boolean;
  curStn: string;
  curKm: number;
  nextStn: string;
  nextKm: number;
  speed: number;
  name?: string;
  category: TrainClassGroup;
}

export interface LiveMapMeta {
  dataId?: number;
  estimated?: number;
  freshCandidates?: number;
  live?: number;
  maxAgeSeconds?: number;
  running?: number;
  timestamp?: string;
  total?: number;
}

export interface LiveMapResponse {
  trains: LiveMapTrain[];
  meta: LiveMapMeta;
}

export interface LiveScheduleStop {
  station_code: string;
  station_name?: string;
  sno: number;
  gtfs_sno?: number;
  distance: number;
  lat: number;
  lng: number;
  platform?: string;
  platform_info?: { percentage: string; platform_number: string }[];
  sch_arrival_date?: string;
  sch_arrival_time?: string;
  sch_arrival_tm?: number;
  sch_departure_date?: string;
  sch_departure_time?: string;
  sch_departure_tm?: number;
  actual_arrival_date?: string;
  actual_arrival_time?: string;
  actual_arrival_tm?: number;
  actual_departure_date?: string;
  actual_departure_time?: string;
  actual_departure_tm?: number;
  delay_in_arrival?: number;
  delay_in_departure?: number;
  departed?: boolean;
  stops?: boolean;
  updated_at?: string;
}

export interface LiveStatusResponse {
  train_number?: string;
  train_name?: string;
  train_type?: string;
  source_station?: string;
  destination_station?: string;
  start_date?: string;
  curStn?: string;
  delay?: number;
  departed?: boolean;
  departedCurStn?: boolean;
  distance?: number;
  eta?: boolean;
  lat?: number;
  lng?: number;
  running_status?: string;
  lastUpdateIsoDate?: string;
  lastUpdated?: string;
  days_schedule?: LiveScheduleStop[];
  cancelled_info?: unknown;
  rescheduled_info?: unknown;
}

export interface RouteStopPoint {
  code: string;
  name: string;
  lat: number;
  lng: number;
  km: number;
  day: number;
  is_stop: boolean;
  arr_time?: string;
  dep_time?: string;
  platform?: string;
}

export interface TrainRouteData {
  trainNumber: string;
  trainName?: string;
  fromCode?: string;
  toCode?: string;
  fromName?: string;
  toName?: string;
  distanceKm?: number;
  /** Physical curved track coordinates as [lng, lat][] */
  coordinates: [number, number][];
  stops: RouteStopPoint[];
}

export interface TrainFacts {
  train_no: string;
  train_name: string;
  type?: string;
  from?: { code: string; name: string; lat: number; lng: number };
  to?: { code: string; name: string; lat: number; lng: number };
  return_train?: string;
  runs_on?: string;
  next_run?: string;
  distance_km?: number;
  duration_min?: number;
  halts?: number;
  technical_halts?: number;
  stations_passed?: number;
  average_kmh?: number;
  average_moving_kmh?: number;
  fastest_section?: { from: string; to: string; km: number; min: number; kmh: number };
  longest_nonstop?: { from: string; to: string; km: number; min: number; kmh: number; stations_passed?: number };
  longest_halt?: { station: string; min: number };
  reverses_at?: string[];
  classes?: string[];
  coaches?: string[];
  coach_count?: Record<string, number>;
}

export interface CoachInfo {
  code: string;
  position: number;
  kind: string;
}

export interface CoachCompositionResponse {
  basis?: string;
  coaches: CoachInfo[];
  plans?: Record<
    string,
    {
      name: string;
      seats: number;
      bays?: {
        label?: string;
        rows?: {
          left?: { n: number; t: string }[];
          right?: { n: number; t: string }[];
        }[];
      }[];
    }
  >;
}

export interface PNRPassenger {
  number: number;
  booking_status?: string;
  current_status?: string;
  coach?: string;
  berth?: string;
  berth_type?: string;
}

export interface PNRDetails {
  pnr: string;
  train_number: string;
  train_name: string;
  doj: string;
  quota?: string;
  class?: string;
  chart_prepared?: boolean;
  boarding_station?: {
    code: string;
    name: string;
    departure_time?: string;
    platform?: string;
  };
  destination_station?: {
    code: string;
    name: string;
    arrival_time?: string;
  };
  passenger_count?: number;
  passengers: PNRPassenger[];
}

export interface RouteSearchTrain {
  number: string;
  name: string;
  off_name?: string;
  type?: number;
  from_code: string;
  from_name: string;
  to_code: string;
  to_name: string;
  dep_time: string;
  arr_time: string;
  duration: string;
  distance_km: number;
  runs_today?: boolean;
  rake?: string;
  from_stop?: {
    platform?: string;
    day_num?: number;
    halt_min?: number;
  };
  to_stop?: {
    platform?: string;
    day_num?: number;
    halt_min?: number;
  };
}

export interface StationBoardTrain {
  train_no: string;
  train_name: string;
  run_date?: string;
  from: string;
  from_name?: string;
  to: string;
  to_name?: string;
  call?: string;
  arrives_at?: string;
  departs_at?: string;
  halt_min?: number;
  platform?: string;
  status?: string;
  delay_min?: number;
  typical_delay_min?: number;
  last_seen_at?: string;
  last_seen_time?: string;
  classes?: string[];
  notice?: string;
  next_station?: string;
  previous_station?: string;
}

export interface StationBoardResponse {
  count?: number;
  found?: number;
  from?: string;
  to?: string;
  station: {
    code: string;
    name: string;
    lat: number;
    lng: number;
  };
  trains: StationBoardTrain[];
}

export interface StationSearchItem {
  code: string;
  name: string;
}

export interface TrainSearchItem {
  number: string;
  name: string;
}

export const TRAIN_CATEGORY_META: Record<
  TrainClassGroup,
  { label: string; color: string; glow: string; badgeBg: string; badgeText: string }
> = {
  vande_bharat: {
    label: 'Vande Bharat',
    color: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.7)',
    badgeBg: 'rgba(14, 165, 233, 0.22)',
    badgeText: '#7dd3fc',
  },
  rajdhani: {
    label: 'Rajdhani',
    color: '#f43f5e',
    glow: 'rgba(244, 63, 94, 0.7)',
    badgeBg: 'rgba(244, 63, 94, 0.22)',
    badgeText: '#fda4af',
  },
  shatabdi: {
    label: 'Shatabdi',
    color: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.7)',
    badgeBg: 'rgba(245, 158, 11, 0.22)',
    badgeText: '#fde68a',
  },
  superfast: {
    label: 'Superfast',
    color: '#60a5fa',
    glow: 'rgba(96, 165, 250, 0.65)',
    badgeBg: 'rgba(59, 130, 246, 0.22)',
    badgeText: '#bfdbfe',
  },
  express: {
    label: 'Express',
    color: '#22d3ee',
    glow: 'rgba(34, 211, 238, 0.65)',
    badgeBg: 'rgba(6, 182, 212, 0.2)',
    badgeText: '#a5f3fc',
  },
  passenger: {
    label: 'Passenger / MEMU',
    color: '#34d399',
    glow: 'rgba(52, 211, 153, 0.65)',
    badgeBg: 'rgba(16, 185, 129, 0.2)',
    badgeText: '#a7f3d0',
  },
  suburban: {
    label: 'Suburban / EMU',
    color: '#a78bfa',
    glow: 'rgba(167, 139, 250, 0.65)',
    badgeBg: 'rgba(139, 92, 246, 0.2)',
    badgeText: '#ddd6fe',
  },
  special: {
    label: 'Special',
    color: '#fb923c',
    glow: 'rgba(251, 146, 60, 0.65)',
    badgeBg: 'rgba(249, 115, 22, 0.2)',
    badgeText: '#fed7aa',
  },
  other: {
    label: 'Other',
    color: '#94a3b8',
    glow: 'rgba(148, 163, 184, 0.5)',
    badgeBg: 'rgba(148, 163, 184, 0.2)',
    badgeText: '#cbd5e1',
  },
};

export function inferTrainCategory(
  typeId?: number,
  nameOrType?: string,
  trainNo?: string,
): TrainClassGroup {
  const txt = (nameOrType ?? '').toLowerCase();
  if (txt.includes('vande bharat') || txt.includes('vb ') || txt === 'vb') return 'vande_bharat';
  if (txt.includes('rajdhani')) return 'rajdhani';
  if (txt.includes('shatabdi') && !txt.includes('jan shatabdi')) return 'shatabdi';
  if (txt.includes('suburban') || txt.includes('emu') || txt.includes('local')) return 'suburban';
  if (txt.includes('passenger') || txt.includes('memu') || txt.includes('demu')) return 'passenger';
  if (txt.includes('special') || txt.includes('clone') || txt.includes('spl')) return 'special';
  if (txt.includes('superfast') || txt.includes('suf') || txt.includes('duronto') || txt.includes('amrit bharat') || txt.includes('tejas')) return 'superfast';
  if (txt.includes('express') || txt.includes('mail') || txt.includes('exp')) return 'express';

  // Fallback on train number convention (Indian Railways official numbering!)
  const no = trainNo ?? '';
  if (no.startsWith('0')) return 'special';
  if (no.startsWith('9') || no.startsWith('37') || no.startsWith('40')) return 'suburban';
  if (no.startsWith('5') || no.startsWith('6') || no.startsWith('7')) return 'passenger';
  if (no.startsWith('2243') || no.startsWith('2090') || no.startsWith('2017') || no.startsWith('2060') || no.startsWith('2063') || no.startsWith('2230')) {
    return 'vande_bharat';
  }
  if (no.startsWith('1295') || no.startsWith('1230') || no.startsWith('1242') || no.startsWith('1243') || no.startsWith('2269')) {
    return 'rajdhani';
  }
  if (no.startsWith('1200') || no.startsWith('1201') || no.startsWith('1202') || no.startsWith('1203')) {
    return 'shatabdi';
  }
  if (typeof typeId === 'number') {
    if (typeId === 2) return 'rajdhani';
    if (typeId === 3) return 'shatabdi';
    if (typeId === 8 || typeId === 10 || typeId === 12) return 'passenger';
    if (typeId === 9 || typeId === 11) return 'suburban';
    if (typeId === 1 || typeId === 16 || typeId === 36) return 'superfast';
    if (typeId === 0 || typeId === 4) return 'express';
  }
  if (no.startsWith('12') || no.startsWith('22')) return 'superfast';
  if (no.startsWith('1')) return 'express';
  return 'express';
}
