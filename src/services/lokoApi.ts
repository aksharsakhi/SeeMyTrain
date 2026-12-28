/**
 * Real-data Indian Railways API client powered by Loko (https://loko.devh.in).
 * ZERO mock data, ZERO fake PNRs, ZERO hardcoded schedules.
 * Every request is sent directly from the user's browser with CORS enabled.
 *
 * Required attribution: "Train data by Loko" linking to https://loko.devh.in
 * must remain visibly displayed on every screen showing this data.
 */

import {
  inferTrainCategory,
  type CoachCompositionResponse,
  type LiveMapResponse,
  type LiveMapTrain,
  type LiveStatusResponse,
  type PNRDetails,
  type RouteSearchTrain,
  type RouteStopPoint,
  type StationBoardResponse,
  type StationSearchItem,
  type TrainFacts,
  type TrainRouteData,
  type TrainSearchItem,
} from '../types/railway';

export const LOKO_BASE = 'https://lokox.devh.in';

export class LokoApiError extends Error {
  unblockUrl?: string;
  status?: number;
  constructor(message: string, opts?: { unblockUrl?: string; status?: number }) {
    super(message);
    this.name = 'LokoApiError';
    this.unblockUrl = opts?.unblockUrl;
    this.status = opts?.status;
  }
}

/** Simple in-memory TTL cache to respect Loko's 4 req/s per-path fair-use limit */
const cache = new Map<string, { expires: number; value: unknown }>();

async function lokoFetch<T>(
  path: string,
  init?: RequestInit,
  ttlMs = 30_000,
  bypassCache = false,
): Promise<T> {
  const key = `${init?.method ?? 'GET'}:${path}:${typeof init?.body === 'string' ? init.body : ''}`;
  if (!bypassCache && ttlMs > 0) {
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) {
      return hit.value as T;
    }
  }

  const res = await fetch(`${LOKO_BASE}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();

  // Detect Loko anti-bot / block plain-text response
  if (text.trimStart().startsWith('Have a nice day!')) {
    const match = text.match(/https:\/\/loko\.devh\.in\/unblock\?id=[A-Za-z0-9_-]+/);
    throw new LokoApiError(
      'Live feed temporarily blocked this network/client. Open the unblock link below if this is a mistake.',
      { unblockUrl: match?.[0], status: 403 },
    );
  }

  if (res.status === 429) {
    throw new LokoApiError('Too many requests right now — please wait a second and retry.', {
      status: 429,
    });
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new LokoApiError(
      res.ok
        ? 'Unexpected response from live railway feed.'
        : `Live railway feed returned HTTP ${res.status}.`,
      { status: res.status },
    );
  }

  if (!res.ok) {
    const errObj = data as { error?: string; message?: string };
    throw new LokoApiError(
      errObj?.error || errObj?.message || `Request failed (HTTP ${res.status})`,
      { status: res.status },
    );
  }

  if (ttlMs > 0) {
    cache.set(key, { expires: Date.now() + ttlMs, value: data });
  }
  return data as T;
}

/** Return IST YYYY-MM-DD shifted by offsetDays (0 = today IST, -1 = yesterday IST) */
export function getISTDateString(offsetDays = 0): string {
  const ms = Date.now() + 5.5 * 3600 * 1000 + offsetDays * 86400 * 1000;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** GET /api/v1/live/map — ALL currently running real Indian Railways trains across India */
export async function fetchLiveMap(): Promise<LiveMapResponse> {
  const raw = await lokoFetch<{
    data?: (string | number | null)[][];
    meta?: LiveMapResponse['meta'];
    success?: boolean;
  }>('/api/v1/live/map', { method: 'GET' }, 45_000);

  const rows = Array.isArray(raw.data) ? raw.data : [];
  const trains: LiveMapTrain[] = [];

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 14) continue;
    const trainNo = String(row[0] ?? '').trim();
    const typeId = Number(row[1] ?? 0);
    const dayOffset = Number(row[2] ?? 0);
    const lat = Number(row[3]);
    const lng = Number(row[4]);
    const bearing = Number(row[5] ?? 0);
    const delayMins = Number(row[6] ?? 0);
    const departed = Boolean(Number(row[7] ?? 0));
    const isLive = Boolean(Number(row[8] ?? 0));
    const curStn = String(row[9] ?? '');
    const curKm = Number(row[10] ?? 0);
    const nextStn = String(row[11] ?? '');
    const nextKm = Number(row[12] ?? 0);
    const speed = Number(row[13] ?? 0);

    if (!trainNo || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < 5 || lat > 38 || lng < 66 || lng > 99) continue; // sanity India bbox

    trains.push({
      trainNo,
      typeId,
      dayOffset,
      lat,
      lng,
      bearing: Number.isFinite(bearing) ? bearing : 0,
      delayMins: Number.isFinite(delayMins) ? delayMins : 0,
      departed,
      isLive,
      curStn,
      curKm: Number.isFinite(curKm) ? curKm : 0,
      nextStn,
      nextKm: Number.isFinite(nextKm) ? nextKm : 0,
      speed: Number.isFinite(speed) ? Math.max(0, Math.round(speed)) : 0,
      category: inferTrainCategory(typeId, undefined, trainNo),
    });
  }

  return { trains, meta: raw.meta ?? {} };
}

/** GET /api/v1/search/train?q=... — fuzzy search across all 9,383+ Indian trains */
export async function searchTrainsLive(query: string): Promise<TrainSearchItem[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const raw = await lokoFetch<Record<string, string>[]>(
    `/api/v1/search/train?q=${encodeURIComponent(q)}`,
    { method: 'GET' },
    120_000,
  );
  if (!Array.isArray(raw)) return [];
  const out: TrainSearchItem[] = [];
  for (const obj of raw) {
    if (!obj || typeof obj !== 'object') continue;
    const entries = Object.entries(obj);
    if (entries.length > 0) {
      const [number, name] = entries[0];
      out.push({ number: String(number), name: String(name) });
    }
  }
  return out;
}

/** GET /api/v1/search/station?q=... — fuzzy search across all ~9,000 Indian stations */
export async function searchStationsLive(query: string): Promise<StationSearchItem[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const raw = await lokoFetch<StationSearchItem[]>(
    `/api/v1/search/station?q=${encodeURIComponent(q)}`,
    { method: 'GET' },
    300_000,
  );
  return Array.isArray(raw) ? raw.filter((s) => s && s.code && s.name) : [];
}

/** POST /api/v1/search/route — real direct trains between two stations */
export async function fetchTrainsBetweenLive(
  fromCode: string,
  toCode: string,
  date?: string,
): Promise<RouteSearchTrain[]> {
  const raw = await lokoFetch<{ trains?: RouteSearchTrain[] }>(
    '/api/v1/search/route',
    {
      method: 'POST',
      body: JSON.stringify({
        from: fromCode.trim().toUpperCase(),
        to: toCode.trim().toUpperCase(),
        ...(date ? { date } : { date: getISTDateString(0) }),
      }),
    },
    120_000,
  );
  return Array.isArray(raw?.trains) ? raw.trains : [];
}

/** POST /api/v1/train/live/status — normalized real live running status */
export async function fetchTrainLiveStatus(
  trainNo: string,
  startDate?: string,
): Promise<LiveStatusResponse> {
  const date = startDate ?? getISTDateString(0);
  const raw = await lokoFetch<LiveStatusResponse>(
    '/api/v1/train/live/status',
    {
      method: 'POST',
      body: JSON.stringify({ train_number: trainNo.trim(), date }),
    },
    55_000,
  );
  return { ...raw, train_number: raw.train_number ?? trainNo.trim() };
}

/** GET /api/v1/train/{train_no}/route — real physical GeoJSON track LineString + stops */
export async function fetchTrainRoute(trainNo: string): Promise<TrainRouteData> {
  const raw = await lokoFetch<{
    type?: string;
    features?: {
      geometry?: { type?: string; coordinates?: unknown };
      properties?: Record<string, unknown>;
    }[];
  }>(`/api/v1/train/${encodeURIComponent(trainNo.trim())}/route`, { method: 'GET' }, 3_600_000);

  const coordinates: [number, number][] = [];
  const stops: RouteStopPoint[] = [];
  let meta: Record<string, unknown> = {};

  for (const f of raw?.features ?? []) {
    const geom = f.geometry;
    const props = f.properties ?? {};
    if (geom?.type === 'LineString' && Array.isArray(geom.coordinates)) {
      meta = props;
      for (const c of geom.coordinates) {
        if (Array.isArray(c) && c.length >= 2) {
          const lng = Number(c[0]);
          const lat = Number(c[1]);
          if (Number.isFinite(lng) && Number.isFinite(lat)) {
            coordinates.push([lng, lat]);
          }
        }
      }
    } else if (geom?.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
      meta = props;
      for (const seg of geom.coordinates) {
        if (!Array.isArray(seg)) continue;
        for (const c of seg) {
          if (Array.isArray(c) && c.length >= 2) {
            const lng = Number(c[0]);
            const lat = Number(c[1]);
            if (Number.isFinite(lng) && Number.isFinite(lat)) {
              coordinates.push([lng, lat]);
            }
          }
        }
      }
    } else if (geom?.type === 'Point' && Array.isArray(geom.coordinates)) {
      const [lng, lat] = geom.coordinates.map(Number);
      if (Number.isFinite(lng) && Number.isFinite(lat) && props.code) {
        stops.push({
          code: String(props.code),
          name: String(props.name ?? props.code),
          lat,
          lng,
          km: Number(props.km ?? 0),
          day: Number(props.day ?? 1),
          is_stop: Boolean(props.is_stop),
          arr_time: props.arr_time ? String(props.arr_time) : undefined,
          dep_time: props.dep_time ? String(props.dep_time) : undefined,
          platform: props.platform ? String(props.platform) : undefined,
        });
      }
    }
  }

  return {
    trainNumber: String(meta.train_number ?? trainNo),
    trainName: meta.train_name ? String(meta.train_name) : undefined,
    fromCode: meta.from_stn_code ? String(meta.from_stn_code) : stops[0]?.code,
    toCode: meta.to_stn_code ? String(meta.to_stn_code) : stops[stops.length - 1]?.code,
    fromName: meta.from_stn_name ? String(meta.from_stn_name) : stops[0]?.name,
    toName: meta.to_stn_name ? String(meta.to_stn_name) : stops[stops.length - 1]?.name,
    distanceKm: typeof meta.distance_km === 'number' ? meta.distance_km : undefined,
    coordinates,
    stops,
  };
}

/** GET /api/v1/train/{train_no}/facts — real speeds, halts, coaches, running days */
export async function fetchTrainFacts(trainNo: string): Promise<TrainFacts> {
  return lokoFetch<TrainFacts>(
    `/api/v1/train/${encodeURIComponent(trainNo.trim())}/facts`,
    { method: 'GET' },
    3_600_000,
  );
}

/** GET /api/v1/train/{train_no}/coaches — real front-to-back coach order & seat layouts */
export async function fetchTrainCoaches(
  trainNo: string,
  station?: string,
  date?: string,
): Promise<CoachCompositionResponse> {
  const qs = new URLSearchParams();
  if (station) qs.set('station', station);
  if (date) qs.set('date', date);
  const qStr = qs.toString() ? `?${qs.toString()}` : '';
  return lokoFetch<CoachCompositionResponse>(
    `/api/v1/train/${encodeURIComponent(trainNo.trim())}/coaches${qStr}`,
    { method: 'GET' },
    600_000,
  );
}

/** POST /api/v1/pnr-details — REAL 10-digit Indian Railways PNR status */
export async function fetchPNRStatusLive(rawPnr: string): Promise<PNRDetails> {
  const pnr = rawPnr.replace(/\D/g, '').slice(0, 10);
  if (pnr.length !== 10) {
    throw new LokoApiError('Please enter a valid 10-digit PNR number.');
  }
  const raw = await lokoFetch<PNRDetails>(
    '/api/v1/pnr-details',
    {
      method: 'POST',
      body: JSON.stringify({ pnr }),
    },
    180_000,
  );
  if (!raw?.train_number) {
    throw new LokoApiError('PNR not found or flushed. Double-check the 10-digit number.');
  }
  return raw;
}

/** GET /api/v1/station/{code}/board — real live station arrivals & departures */
export async function fetchStationBoard(
  code: string,
  limit = 25,
): Promise<StationBoardResponse> {
  return lokoFetch<StationBoardResponse>(
    `/api/v1/station/${encodeURIComponent(code.trim().toUpperCase())}/board?limit=${limit}`,
    { method: 'GET' },
    60_000,
  );
}

/** POST /api/v1/resolve/names — batch resolve station codes & train numbers */
export async function resolveNames(
  stationCodes: string[] = [],
  trainNumbers: string[] = [],
): Promise<{ stations: Record<string, string>; trains: Record<string, string> }> {
  const raw = await lokoFetch<{
    stations?: Record<string, string>;
    trains?: Record<string, string>;
  }>(
    '/api/v1/resolve/names',
    {
      method: 'POST',
      body: JSON.stringify({
        request_stations: stationCodes,
        request_trains: trainNumbers,
      }),
    },
    3_600_000,
  );
  return {
    stations: raw?.stations ?? {},
    trains: raw?.trains ?? {},
  };
}
