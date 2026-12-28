import type { DataSource, LiveTrainSnapshot, TrainDef } from '../types/railway';

/** Convert current UTC epoch to IST (UTC + 5:30) */
export function getISTParts(date = new Date()): {
  hour: number;
  minute: number;
  second: number;
  totalMinutes: number;
  clockStr: string;
  dayOfWeek: number;
  dateKey: string;
} {
  const istMs = date.getTime() + 5.5 * 60 * 60 * 1000;
  const d = new Date(istMs);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const second = d.getUTCSeconds();
  const totalMinutes = hour * 60 + minute + second / 60;
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
  const dateKey = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return {
    hour,
    minute,
    second,
    totalMinutes,
    clockStr: `${pad(hour)}:${pad(minute)}`,
    dayOfWeek: d.getUTCDay(),
    dateKey,
  };
}

/** Format minute offset (can be >= 1440 for multi-day) as HH:MM */
export function formatMinutesAsTime(min: number): string {
  const wrapped = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDuration(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = Math.round(totalMin % 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Deterministic daily delay seed so each train has a realistic, stable delay today */
function hashTrainDelay(trainNumber: string, dateKey: string, category: TrainDef['category']): number {
  let h = 2166136261;
  const str = `${trainNumber}:${dateKey}`;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const r = ((h >>> 0) % 1000) / 1000;
  // Realistic punctuality by Indian Railways train class
  if (category === 'vande_bharat') return r < 0.72 ? 0 : Math.round(r * 9);
  if (category === 'shatabdi') return r < 0.65 ? 0 : Math.round(r * 14);
  if (category === 'rajdhani') return r < 0.55 ? 0 : Math.round(r * 22);
  if (category === 'suburban') return r < 0.68 ? 0 : Math.round(r * 7);
  if (category === 'express') return r < 0.35 ? 0 : Math.round(r * 38);
  if (category === 'special') return r < 0.25 ? 0 : Math.round(10 + r * 45);
  return r < 0.4 ? 0 : Math.round(r * 28);
}

/** Bearing in degrees clockwise from North */
export function computeBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Compute real-time snapshot for a train.
 * If `overrideProgress` (0..1) is provided (from user scrubbing timeline),
 * computes telemetry at that exact point in the journey!
 */
export function computeLiveSnapshot(
  train: TrainDef,
  options?: {
    now?: Date;
    overrideProgress?: number | null;
    overrideDelayMin?: number;
    source?: DataSource;
    sourceNote?: string;
  },
): LiveTrainSnapshot {
  const now = options?.now ?? new Date();
  const ist = getISTParts(now);
  const stops = train.stops;
  const firstStop = stops[0];
  const lastStop = stops[stops.length - 1];
  const originDep = firstStop.depMin ?? 0;
  const destArr = lastStop.arrMin ?? originDep + 360;
  const totalDurationMin = Math.max(10, destArr - originDep);
  const totalDistKm = Math.max(1, lastStop.distKm);

  const delayMin =
    options?.overrideDelayMin !== undefined
      ? options.overrideDelayMin
      : hashTrainDelay(train.number, ist.dateKey, train.category);

  // Determine elapsed time within active journey (wrap smoothly modulo cycle so every train is actively running on map!)
  let elapsedMin: number;
  if (typeof options?.overrideProgress === 'number') {
    elapsedMin = Math.max(0, Math.min(1, options.overrideProgress)) * totalDurationMin;
  } else {
    // Effective minute shifted by real IST minus live delay
    const rawElapsed = ist.totalMinutes - delayMin - originDep;
    const mod = ((rawElapsed % totalDurationMin) + totalDurationMin) % totalDurationMin;
    // If train runs >= 24h, wrap smoothly on 24h cycle using mod above
    elapsedMin = mod;
  }

  const currentJourneyMin = originDep + elapsedMin;

  // Locate segment (either stopped at a station or between two stops)
  let prevIdx = 0;
  let nextIdx = 1;
  let atStation = false;
  let segT = 0;
  let speedKmh = 0;

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    const aArr = a.arrMin ?? a.depMin ?? originDep;
    const aDep = a.depMin ?? aArr;
    const bArr = b.arrMin ?? b.depMin ?? destArr;

    // Halted at station a
    if (currentJourneyMin >= aArr && currentJourneyMin <= aDep && aDep > aArr) {
      prevIdx = i;
      nextIdx = i + 1;
      atStation = true;
      segT = 0;
      speedKmh = 0;
      break;
    }

    // Moving between a and b
    if (currentJourneyMin >= aDep && currentJourneyMin <= bArr) {
      prevIdx = i;
      nextIdx = i + 1;
      const segDur = Math.max(1, bArr - aDep);
      segT = Math.max(0, Math.min(1, (currentJourneyMin - aDep) / segDur));
      const segDist = Math.max(0.5, b.distKm - a.distKm);
      const avgSpeed = (segDist / segDur) * 60;
      // Smooth acceleration curve out of station & braking into station
      const ramp =
        segT < 0.1
          ? 0.25 + (segT / 0.1) * 0.75
          : segT > 0.9
            ? 0.25 + ((1 - segT) / 0.1) * 0.75
            : 1.0 + Math.sin(segT * Math.PI * 6 + Number(train.number)) * 0.06;
      // Target realistic cruising speed
      const baseCruise = Math.min(train.maxSpeedKmh, Math.max(avgSpeed * 1.12, 42));
      speedKmh = Math.round(Math.max(12, Math.min(train.maxSpeedKmh, baseCruise * ramp)));
      break;
    }
  }

  const prevStop = stops[prevIdx];
  const nextStop = stops[nextIdx];
  const lat = prevStop.lat + (nextStop.lat - prevStop.lat) * segT;
  const lng = prevStop.lng + (nextStop.lng - prevStop.lng) * segT;
  const heading = computeBearing(prevStop.lat, prevStop.lng, nextStop.lat, nextStop.lng);

  const distCoveredKm = prevStop.distKm + (nextStop.distKm - prevStop.distKm) * segT;
  const distFromPrevKm = Math.max(0, distCoveredKm - prevStop.distKm);
  const distToNextKm = Math.max(0, nextStop.distKm - distCoveredKm);
  const progress = Math.max(0, Math.min(1, distCoveredKm / totalDistKm));

  const approachingStation = !atStation && distToNextKm <= Math.min(3.5, (nextStop.distKm - prevStop.distKm) * 0.14);

  const nextScheduledMin = nextStop.arrMin ?? nextStop.depMin ?? destArr;
  const nextEtaScheduled = formatMinutesAsTime(nextScheduledMin);
  const nextEtaLive = formatMinutesAsTime(nextScheduledMin + delayMin);

  let delayLabel = 'On Time';
  if (delayMin > 0) {
    delayLabel = delayMin >= 60 ? `${Math.floor(delayMin / 60)}h ${delayMin % 60}m late` : `+${delayMin}m late`;
  }

  const signalAspect: LiveTrainSnapshot['signalAspect'] = atStation
    ? 'red'
    : approachingStation
      ? distToNextKm < 1.2
        ? 'yellow'
        : 'double-yellow'
      : 'green';

  return {
    train,
    source: options?.source ?? 'ESTIMATED',
    sourceNote: options?.sourceNote ?? 'Synced to IST timetable & real rail corridor',
    progress,
    lat,
    lng,
    heading,
    speedKmh,
    delayMin,
    atStation,
    approachingStation,
    distToNextKm,
    distFromPrevKm,
    distCoveredKm,
    totalDistKm,
    prevStopIndex: prevIdx,
    nextStopIndex: nextIdx,
    prevStop,
    nextStop,
    nextEtaScheduled,
    nextEtaLive,
    delayLabel,
    signalAspect,
    istClock: ist.clockStr,
    istMinute: ist.totalMinutes,
    elapsedMin,
    totalDurationMin,
  };
}

/**
 * Determine time-of-day solar phase from IST hour (0..24) or manual override
 */
export function resolveAtmosphere(mode: 'auto' | 'dawn' | 'day' | 'dusk' | 'night', istMinute?: number): {
  phase: 'dawn' | 'day' | 'dusk' | 'night';
  sunElevation: number; // -1..1
  nightFactor: number; // 0 (bright day) .. 1 (full night)
  duskFactor: number; // 0..1 golden glow peak
} {
  if (mode === 'dawn') return { phase: 'dawn', sunElevation: 0.14, nightFactor: 0.35, duskFactor: 0.85 };
  if (mode === 'day') return { phase: 'day', sunElevation: 0.78, nightFactor: 0.0, duskFactor: 0.0 };
  if (mode === 'dusk') return { phase: 'dusk', sunElevation: 0.06, nightFactor: 0.45, duskFactor: 0.95 };
  if (mode === 'night') return { phase: 'night', sunElevation: -0.5, nightFactor: 1.0, duskFactor: 0.0 };

  const h = (istMinute ?? getISTParts().totalMinutes) / 60;
  if (h >= 5.2 && h < 7.2) {
    const t = (h - 5.2) / 2.0;
    return { phase: 'dawn', sunElevation: 0.02 + t * 0.25, nightFactor: 0.65 * (1 - t), duskFactor: Math.sin(t * Math.PI) * 0.85 };
  }
  if (h >= 7.2 && h < 17.0) {
    const t = (h - 7.2) / 9.8;
    return { phase: 'day', sunElevation: 0.3 + Math.sin(t * Math.PI) * 0.6, nightFactor: 0, duskFactor: 0 };
  }
  if (h >= 17.0 && h < 19.3) {
    const t = (h - 17.0) / 2.3;
    return { phase: 'dusk', sunElevation: 0.22 * (1 - t), nightFactor: t * 0.78, duskFactor: Math.sin(t * Math.PI) * 1.0 };
  }
  return { phase: 'night', sunElevation: -0.45, nightFactor: 0.96, duskFactor: 0 };
}
