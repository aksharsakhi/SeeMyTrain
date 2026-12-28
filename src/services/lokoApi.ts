/**
 * Real-data Indian Railways API client powered by Loko (https://loko.devh.in).
 * ZERO mock data, ZERO fake PNRs, ZERO hardcoded schedules.
 *
 * Includes:
 *  - AbortSignal support on every call
 *  - In-flight request deduplication (prevents duplicate calls under StrictMode / rapid clicks)
 *  - Bounded TTL cache with automatic expiry cleanup + explicit bypassCache for Refresh
 *  - Respectful handling of Loko's 4 req/s limit (no hammering, clean 429 & unblock errors)
 *  - Null-safety, strict 10-digit PNR check, safe MultiLineString handling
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
const MAX_CACHE_ENTRIES = 120;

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

interface CacheEntry {
  expires: number;
  fetchedAt: number;
  value: unknown;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<CacheEntry>>();

function pruneCache() {
  const now = Date.now();
  for (const [k, v] of cache) {
    if (v.expires <= now) cache.delete(k);
  }
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
    else break;
  }
}

async function lokoFetchEntry<T>(
  path: string,
  opts?: {
    method?: 'GET' | 'POST';
    body?: Record<string, unknown>;
    cacheKey?: string;
    ttlMs?: number;
    bypassCache?: boolean;
    signal?: AbortSignal;
    shouldCache?: (val: T) => boolean;
  },
): Promise<{ data: T; fetchedAt: number }> {
  const method = opts?.method ?? 'GET';
  const bodyStr = opts?.body ? JSON.stringify(opts.body) : undefined;
  const key = opts?.cacheKey ?? `${method}:${path}:${bodyStr ?? ''}`;
  const ttlMs = opts?.ttlMs ?? 30_000;

  if (!opts?.bypassCache && ttlMs > 0) {
    const hit = cache.get(key);
    if (hit) {
      if (hit.expires > Date.now()) {
        // Refresh LRU order
        cache.delete(key);
        cache.set(key, hit);
        return { data: hit.value as T, fetchedAt: hit.fetchedAt };
      }
      cache.delete(key);
    }
  }

  // Deduplicate concurrent identical requests unless explicitly bypassing cache
  if (!opts?.bypassCache && inFlight.has(key)) {
    const shared = await inFlight.get(key)!;
    return { data: shared.value as T, fetchedAt: shared.fetchedAt };
  }

  const runPromise = (async (): Promise<CacheEntry> => {
    const res = await fetch(`${LOKO_BASE}${path}`, {
      method,
      body: bodyStr,
      signal: opts?.signal,
      headers: {
        Accept: 'application/json',
        ...(bodyStr ? { 'Content-Type': 'application/json' } : {}),
      },
    });

    const text = await res.text();

    if (text.trimStart().startsWith('Have a nice day!')) {
      const match = text.match(/https:\/\/loko\.devh\.in\/unblock\?id=[A-Za-z0-9_-]+/);
      throw new LokoApiError(
        'Live feed temporarily blocked this network/client. Open the unblock link below if this is a mistake.',
        { unblockUrl: match?.[0], status: 403 },
      );
    }

    if (res.status === 429) {
      throw new LokoApiError('Rate limit hit — please wait a second and try again.', {
        status: 429,
      });
    }

    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      throw new LokoApiError(
        res.ok
          ? 'Unexpected response from live railway feed.'
          : `Live railway feed returned HTTP ${res.status}.`,
        { status: res.status },
      );
    }

    if (!res.ok) {
      const errObj = parsed as { error?: string; message?: string } | null;
      throw new LokoApiError(
        errObj?.error || errObj?.message || `Request failed (HTTP ${res.status})`,
        { status: res.status },
      );
    }

    const entry: CacheEntry = {
      expires: Date.now() + ttlMs,
      fetchedAt: Date.now(),
      value: parsed,
    };

    const okToCache = ttlMs > 0 && parsed !== null && (!opts?.shouldCache || opts.shouldCache(parsed as T));
    if (okToCache) {
      cache.set(key, entry);
      pruneCache();
    }
    return entry;
  })();

  if (!opts?.bypassCache && !opts?.signal) {
    inFlight.set(key, runPromise);
  }

  try {
    const entry = await runPromise;
    return { data: entry.value as T, fetchedAt: entry.fetchedAt };
  } finally {
    inFlight.delete(key);
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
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

export function isValidIndiaCoord(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 5 &&
    lat <= 38 &&
    lng >= 66 &&
    lng <= 99
  );
}

/** GET /api/v1/live/map — ALL currently running real Indian Railways trains across India */
export async function fetchLiveMap(opts?: {
  bypassCache?: boolean;
  signal?: AbortSignal;
}): Promise<LiveMapResponse & { fetchedAt: number }> {
  const { data: raw, fetchedAt } = await lokoFetchEntry<{
    data?: (string | number | null)[][];
    meta?: LiveMapResponse['meta'];
  } | null>('/api/v1/live/map', {
    ttlMs: 45_000,
    bypassCache: opts?.bypassCache,
    signal: opts?.signal,
    shouldCache: (v) => Boolean(v && Array.isArray(v.data) && v.data.length > 0),
  });

  const rows = Array.isArray(raw?.data) ? raw.data : [];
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

    if (!trainNo || !isValidIndiaCoord(lat, lng)) continue;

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

  return { trains, meta: raw?.meta ?? {}, fetchedAt };
}

/** GET /api/v1/search/train?q=... — fuzzy search across all 9,383+ Indian trains */
export async function searchTrainsLive(
  query: string,
  signal?: AbortSignal,
): Promise<TrainSearchItem[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const { data: raw } = await lokoFetchEntry<Record<string, string>[] | null>(
    `/api/v1/search/train?q=${encodeURIComponent(q)}`,
    {
      cacheKey: `search_train:${q.toLowerCase()}`,
      ttlMs: 180_000,
      signal,
    },
  );
  if (!Array.isArray(raw)) return [];
  const out: TrainSearchItem[] = [];
  for (const obj of raw) {
    if (!obj || typeof obj !== 'object') continue;
    const entries = Object.entries(obj);
    if (entries.length > 0) {
      out.push({ number: String(entries[0][0]), name: String(entries[0][1]) });
    }
  }
  return out;
}

/** GET /api/v1/search/station?q=... — fuzzy search across all ~9,000 Indian stations */
export async function searchStationsLive(
  query: string,
  signal?: AbortSignal,
): Promise<StationSearchItem[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const { data: raw } = await lokoFetchEntry<StationSearchItem[] | null>(
    `/api/v1/search/station?q=${encodeURIComponent(q)}`,
    {
      cacheKey: `search_stn:${q.toLowerCase()}`,
      ttlMs: 300_000,
      signal,
    },
  );
  return Array.isArray(raw) ? raw.filter((s) => s && s.code && s.name) : [];
}

/** POST /api/v1/search/route — real direct trains between two stations */
export async function fetchTrainsBetweenLive(
  fromCode: string,
  toCode: string,
  date?: string,
  signal?: AbortSignal,
): Promise<RouteSearchTrain[]> {
  const { data: raw } = await lokoFetchEntry<{ trains?: RouteSearchTrain[] } | null>(
    '/api/v1/search/route',
    {
      method: 'POST',
      body: {
        from: fromCode.trim().toUpperCase(),
        to: toCode.trim().toUpperCase(),
        date: date ?? getISTDateString(0),
      },
      ttlMs: 120_000,
      signal,
    },
  );
  return Array.isArray(raw?.trains) ? raw.trains : [];
}

/** POST /api/v1/train/live/status — normalized real live running status */
export async function fetchTrainLiveStatus(
  trainNo: string,
  startDate?: string,
  opts?: { signal?: AbortSignal; bypassCache?: boolean },
): Promise<LiveStatusResponse> {
  const date = startDate ?? getISTDateString(0);
  const { data: raw } = await lokoFetchEntry<LiveStatusResponse | null>(
    '/api/v1/train/live/status',
    {
      method: 'POST',
      body: { train_number: trainNo.trim(), date },
      ttlMs: 55_000,
      bypassCache: opts?.bypassCache,
      signal: opts?.signal,
    },
  );
  if (!raw || typeof raw !== 'object') {
    throw new LokoApiError('No live status returned for this train.');
  }
  return { ...raw, train_number: raw.train_number ?? trainNo.trim() };
}

/** GET /api/v1/train/{train_no}/route — real physical GeoJSON track LineString + stops */
export async function fetchTrainRoute(
  trainNo: string,
  signal?: AbortSignal,
): Promise<TrainRouteData> {
  const { data: raw } = await lokoFetchEntry<{
    features?: {
      geometry?: { type?: string; coordinates?: unknown };
      properties?: Record<string, unknown>;
    }[];
  } | null>(`/api/v1/train/${encodeURIComponent(trainNo.trim())}/route`, {
    ttlMs: 3_600_000,
    signal,
    shouldCache: (v) => Boolean(v && Array.isArray(v.features) && v.features.length > 0),
  });

  const coordinates: [number, number][] = [];
  const stops: RouteStopPoint[] = [];
  let meta: Record<string, unknown> = {};
  let bestMultiSegLen = 0;

  for (const f of raw?.features ?? []) {
    const geom = f.geometry;
    const props = f.properties ?? {};
    if (geom?.type === 'LineString' && Array.isArray(geom.coordinates)) {
      if (Object.keys(meta).length === 0) meta = props;
      if (geom.coordinates.length > coordinates.length) {
        coordinates.length = 0;
        for (const c of geom.coordinates) {
          if (Array.isArray(c) && c.length >= 2) {
            const lng = Number(c[0]);
            const lat = Number(c[1]);
            if (Number.isFinite(lng) && Number.isFinite(lat)) {
              coordinates.push([lng, lat]);
            }
          }
        }
      }
    } else if (geom?.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
      if (Object.keys(meta).length === 0) meta = props;
      // Pick the longest continuous track chain so we never join disconnected segments
      for (const seg of geom.coordinates) {
        if (!Array.isArray(seg) || seg.length <= bestMultiSegLen) continue;
        bestMultiSegLen = seg.length;
        coordinates.length = 0;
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
      if (isValidIndiaCoord(lat, lng) && props.code) {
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
export async function fetchTrainFacts(
  trainNo: string,
  signal?: AbortSignal,
): Promise<TrainFacts> {
  const { data } = await lokoFetchEntry<TrainFacts>(
    `/api/v1/train/${encodeURIComponent(trainNo.trim())}/facts`,
    { ttlMs: 3_600_000, signal },
  );
  return data;
}

/** GET /api/v1/train/{train_no}/coaches — real front-to-back coach order & seat layouts */
export async function fetchTrainCoaches(
  trainNo: string,
  station?: string,
  date?: string,
  signal?: AbortSignal,
): Promise<CoachCompositionResponse> {
  const qs = new URLSearchParams();
  if (station) qs.set('station', station);
  if (date) qs.set('date', date);
  const qStr = qs.toString() ? `?${qs.toString()}` : '';
  const { data } = await lokoFetchEntry<CoachCompositionResponse>(
    `/api/v1/train/${encodeURIComponent(trainNo.trim())}/coaches${qStr}`,
    { ttlMs: 600_000, signal },
  );
  return data;
}

/** POST /api/v1/pnr-details — REAL 10-digit Indian Railways PNR status */
export async function fetchPNRStatusLive(
  rawPnr: string,
  signal?: AbortSignal,
): Promise<PNRDetails> {
  const pnr = rawPnr.replace(/\D/g, '');
  if (pnr.length !== 10) {
    throw new LokoApiError('Please enter an exact 10-digit PNR number.');
  }
  const { data: raw } = await lokoFetchEntry<PNRDetails | null>('/api/v1/pnr-details', {
    method: 'POST',
    body: { pnr },
    ttlMs: 180_000,
    signal,
  });
  if (!raw?.train_number) {
    throw new LokoApiError('PNR not found or flushed. Double-check the 10-digit number.');
  }
  return raw;
}

/** GET /api/v1/station/{code}/board — real live station arrivals & departures */
export async function fetchStationBoard(
  code: string,
  limit = 25,
  opts?: { signal?: AbortSignal; bypassCache?: boolean },
): Promise<StationBoardResponse> {
  const { data } = await lokoFetchEntry<StationBoardResponse>(
    `/api/v1/station/${encodeURIComponent(code.trim().toUpperCase())}/board?limit=${limit}`,
    { ttlMs: 60_000, bypassCache: opts?.bypassCache, signal: opts?.signal },
  );
  return data;
}

/** POST /api/v1/resolve/names — batch resolve station codes & train numbers (deduped & sorted cache key) */
export async function resolveNames(
  stationCodes: string[] = [],
  trainNumbers: string[] = [],
  signal?: AbortSignal,
): Promise<{ stations: Record<string, string>; trains: Record<string, string> }> {
  const stations = Array.from(new Set(stationCodes.filter(Boolean).map((c) => c.toUpperCase()))).sort();
  const trains = Array.from(new Set(trainNumbers.filter(Boolean))).sort();
  if (stations.length === 0 && trains.length === 0) {
    return { stations: {}, trains: {} };
  }
  const { data: raw } = await lokoFetchEntry<{
    stations?: Record<string, string>;
    trains?: Record<string, string>;
  } | null>('/api/v1/resolve/names', {
    method: 'POST',
    body: { request_stations: stations, request_trains: trains },
    cacheKey: `resolve:${stations.join(',')}|${trains.join(',')}`,
    ttlMs: 3_600_000,
    signal,
    shouldCache: (v) =>
      Boolean(v && (Object.keys(v.stations ?? {}).length > 0 || Object.keys(v.trains ?? {}).length > 0)),
  });
  return {
    stations: raw?.stations ?? {},
    trains: raw?.trains ?? {},
  };
}
