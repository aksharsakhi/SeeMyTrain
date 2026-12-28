import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Box,
  Building2,
  Camera,
  Check,
  ExternalLink,
  Eye,
  Globe2,
  List,
  Loader2,
  Map as MapIcon,
  Navigation2,
  Radar,
  RefreshCw,
  Rotate3d,
  Search,
  Share2,
  TrainFront,
  Wind,
  X,
} from 'lucide-react';
import {
  inferTrainCategory,
  TRAIN_CATEGORY_META,
  type CameraMode,
  type CoachCompositionResponse,
  type LiveMapMeta,
  type LiveMapTrain,
  type LiveStatusResponse,
  type MapStyleMode,
  type TrainClassGroup,
  type TrainFacts,
  type TrainRouteData,
} from './types/railway';
import {
  fetchLiveMap,
  fetchTrainCoaches,
  fetchTrainFacts,
  fetchTrainLiveStatus,
  fetchTrainRoute,
  getISTDateString,
  LokoApiError,
  resolveNames,
} from './services/lokoApi';
import { trainAudio } from './utils/audio';
import { RealMapEngine } from './components/RealMapEngine';
import { SearchModal } from './components/SearchModal';
import { TrainDetailSheet } from './components/TrainDetailSheet';
import { StationBoardSheet } from './components/StationBoardSheet';

const ALL_CATEGORIES: TrainClassGroup[] = [
  'vande_bharat',
  'rajdhani',
  'shatabdi',
  'superfast',
  'express',
  'passenger',
  'suburban',
  'special',
];

const CAMERA_MODES: { id: CameraMode; label: string; icon: typeof Navigation2 }[] = [
  { id: 'chase', label: 'Chase', icon: Navigation2 },
  { id: 'front', label: 'Cab', icon: Camera },
  { id: 'side', label: 'Side', icon: Eye },
  { id: 'orbit', label: 'Orbit', icon: Rotate3d },
  { id: 'aerial', label: 'Aerial', icon: Wind },
  { id: 'closeup', label: 'Close', icon: Box },
  { id: 'map', label: 'Map', icon: MapIcon },
];

const MAP_STYLES: { id: MapStyleMode; label: string }[] = [
  { id: 'satellite', label: 'Satellite' },
  { id: 'radar', label: 'Radar' },
  { id: 'street', label: 'Street' },
];

function delayText(mins: number): string {
  if (!mins || mins <= 1) return 'On Time';
  if (mins >= 60) return `+${Math.floor(mins / 60)}h ${mins % 60}m late`;
  return `+${mins}m late`;
}

export function App() {
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialIs3D = initialParams.get('mode') === '3d';

  // Live India network state
  const [trains, setTrains] = useState<LiveMapTrain[]>([]);
  const [meta, setMeta] = useState<LiveMapMeta>({});
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<{ msg: string; unblockUrl?: string } | null>(null);

  // Filters & view state (initialized cleanly so zero frame-1 style switch crash!)
  const [activeCategories, setActiveCategories] = useState<Set<TrainClassGroup>>(
    () => new Set(ALL_CATEGORIES),
  );
  const [onlyLiveGps, setOnlyLiveGps] = useState(false);
  const [mapStyle, setMapStyle] = useState<MapStyleMode>(initialIs3D ? 'satellite' : 'radar');
  const [showBuildings3D, setShowBuildings3D] = useState(false);
  const [showRadarOverlay, setShowRadarOverlay] = useState(true);
  const [cameraMode, setCameraMode] = useState<CameraMode>(initialIs3D ? 'chase' : 'map');

  // Selected train live deep data
  const [selectedTrainNo, setSelectedTrainNo] = useState<string | null>(null);
  const [selectedTrainName, setSelectedTrainName] = useState<string>('');
  const [liveStatus, setLiveStatus] = useState<LiveStatusResponse | null>(null);
  const [route, setRoute] = useState<TrainRouteData | null>(null);
  const [facts, setFacts] = useState<TrainFacts | null>(null);
  const [coaches, setCoaches] = useState<CoachCompositionResponse | null>(null);
  const [stationNames, setStationNames] = useState<Record<string, string>>({});
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailErr, setDetailErr] = useState<string | null>(null);

  // Modals & sheets
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTab, setSearchTab] = useState<'train' | 'route' | 'pnr' | 'station'>('train');
  const [detailOpen, setDetailOpen] = useState(false);
  const [boardStationCode, setBoardStationCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Load real India live map (all ~2,900+ currently running trains!)
  const loadLiveNetwork = useCallback(async () => {
    setFeedLoading(true);
    setFeedError(null);
    try {
      const res = await fetchLiveMap();
      setTrains(res.trains);
      setMeta(res.meta);
    } catch (e) {
      setFeedError({
        msg: e instanceof Error ? e.message : 'Unable to reach live Indian Railways feed.',
        unblockUrl: e instanceof LokoApiError ? e.unblockUrl : undefined,
      });
    } finally {
      setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLiveNetwork();
    const id = window.setInterval(loadLiveNetwork, 60_000);
    return () => window.clearInterval(id);
  }, [loadLiveNetwork]);

  // Select any train by number and pull real status + physical curved GeoJSON route + facts + coaches
  const selectTrain = useCallback(
    async (trainNo: string, mode: '3d' | 'map' = 'map', hintName?: string) => {
      const clean = trainNo.trim();
      setSelectedTrainNo(clean);
      setSelectedTrainName(hintName ?? '');
      setDetailErr(null);
      setDetailLoading(true);
      setRoute(null);
      setLiveStatus(null);
      setFacts(null);
      setCoaches(null);

      if (mode === '3d') {
        setCameraMode('chase');
        setMapStyle((prev) => (prev === 'radar' ? 'satellite' : prev));
      }

      const mapEntry = trains.find((t) => t.trainNo === clean);
      const startDate = getISTDateString(mapEntry ? -Math.max(0, mapEntry.dayOffset) : 0);

      try {
        const [routeRes, statusRes, factsRes, coachesRes] = await Promise.allSettled([
          fetchTrainRoute(clean),
          fetchTrainLiveStatus(clean, startDate),
          fetchTrainFacts(clean),
          fetchTrainCoaches(clean, mapEntry?.curStn || undefined, startDate),
        ]);

        if (routeRes.status === 'fulfilled') {
          setRoute(routeRes.value);
          if (routeRes.value.trainName) setSelectedTrainName(routeRes.value.trainName);
        }
        let statusVal: LiveStatusResponse | null = null;
        if (statusRes.status === 'fulfilled') {
          statusVal = statusRes.value;
          if (statusVal.running_status === 'not_started' && !mapEntry) {
            try {
              const prevDay = await fetchTrainLiveStatus(clean, getISTDateString(-1));
              if (prevDay.running_status === 'running') statusVal = prevDay;
            } catch {
              // keep today's result
            }
          }
          setLiveStatus(statusVal);
          if (statusVal.train_name) setSelectedTrainName(statusVal.train_name);
        }
        if (factsRes.status === 'fulfilled') {
          setFacts(factsRes.value);
          if (factsRes.value.train_name) setSelectedTrainName(factsRes.value.train_name);
        }
        if (coachesRes.status === 'fulfilled') {
          setCoaches(coachesRes.value);
        }

        // Batch resolve station codes to crisp readable names
        const codes = new Set<string>();
        if (mapEntry?.curStn) codes.add(mapEntry.curStn);
        if (mapEntry?.nextStn) codes.add(mapEntry.nextStn);
        if (statusVal?.curStn) codes.add(statusVal.curStn);
        if (statusVal?.source_station) codes.add(statusVal.source_station);
        if (statusVal?.destination_station) codes.add(statusVal.destination_station);
        statusVal?.days_schedule?.forEach((s) => codes.add(s.station_code));
        if (codes.size > 0) {
          resolveNames(Array.from(codes).slice(0, 80), [clean])
            .then((resolved) => {
              setStationNames((prev) => ({ ...prev, ...resolved.stations }));
              if (resolved.trains[clean]) setSelectedTrainName(resolved.trains[clean]);
            })
            .catch(() => {});
        }

        if (routeRes.status === 'rejected' && statusRes.status === 'rejected') {
          setDetailErr('Could not load live telemetry for this train.');
        }
      } finally {
        setDetailLoading(false);
      }
    },
    [trains],
  );

  // Sync deep-link query params on initial mount
  useEffect(() => {
    const t = initialParams.get('train');
    const m = initialParams.get('mode') === '3d' ? '3d' : 'map';
    const st = initialParams.get('station');
    if (st) setBoardStationCode(st.toUpperCase());
    if (t) selectTrain(t, m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update URL cleanly when selection changes
  useEffect(() => {
    const url = new URL(window.location.href);
    if (selectedTrainNo) {
      url.searchParams.set('train', selectedTrainNo);
      url.searchParams.set('mode', cameraMode === 'map' ? 'map' : '3d');
    } else {
      url.searchParams.delete('train');
      url.searchParams.delete('mode');
    }
    window.history.replaceState({}, '', url.toString());
  }, [selectedTrainNo, cameraMode]);

  const selectedMapTrain = useMemo(
    () => (selectedTrainNo ? trains.find((t) => t.trainNo === selectedTrainNo) ?? null : null),
    [selectedTrainNo, trains],
  );

  const selectedCategory: TrainClassGroup = useMemo(
    () =>
      inferTrainCategory(
        selectedMapTrain?.typeId,
        `${facts?.type ?? ''} ${liveStatus?.train_type ?? ''} ${selectedTrainName}`,
        selectedTrainNo ?? undefined,
      ),
    [selectedMapTrain, facts, liveStatus, selectedTrainName, selectedTrainNo],
  );

  const selectedTrainLive = useMemo(() => {
    if (!selectedTrainNo) return null;
    const lat = liveStatus?.lat ?? selectedMapTrain?.lat ?? route?.stops?.[0]?.lat;
    const lng = liveStatus?.lng ?? selectedMapTrain?.lng ?? route?.stops?.[0]?.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }
    const coachCodes =
      coaches?.coaches
        ?.filter((c) => c.kind.toLowerCase() !== 'engine' && c.code !== 'LOCO')
        .map((c) => c.code) ?? [];
    return {
      trainNo: selectedTrainNo,
      lat,
      lng,
      bearing: selectedMapTrain?.bearing ?? 0,
      speedKmh: selectedMapTrain?.speed ?? Math.round(facts?.average_moving_kmh ?? 0),
      category: selectedCategory,
      coachCodes,
    };
  }, [selectedTrainNo, liveStatus, selectedMapTrain, route, coaches, facts, selectedCategory]);

  // Compute REAL Previous / Current / Next station & journey progress directly from Loko live schedule!
  const journeyInfo = useMemo(() => {
    const sched = (liveStatus?.days_schedule ?? []).filter((s) => s.stops !== false);
    const totalKm =
      liveStatus?.distance ??
      facts?.distance_km ??
      route?.distanceKm ??
      (sched.length > 0 ? Math.round(sched[sched.length - 1].distance) : 0);

    const curCode = liveStatus?.curStn ?? selectedMapTrain?.curStn ?? '';
    const nextCodeFromMap = selectedMapTrain?.nextStn ?? '';

    let prevStop = null as (typeof sched)[number] | null;
    let nextStop = null as (typeof sched)[number] | null;

    if (sched.length > 0) {
      let curIdx = sched.findIndex((s) => s.station_code === curCode);
      if (curIdx === -1) {
        // Find last departed stop
        for (let i = sched.length - 1; i >= 0; i--) {
          if (sched[i].departed) {
            curIdx = i;
            break;
          }
        }
      }
      if (curIdx === -1) curIdx = 0;
      prevStop = sched[curIdx];
      nextStop = sched[Math.min(sched.length - 1, curIdx + 1)];
      if (prevStop?.station_code === nextStop?.station_code && curIdx > 0) {
        prevStop = sched[curIdx - 1];
      }
    }

    const prevCode = prevStop?.station_code ?? curCode;
    const nextCode = nextStop?.station_code ?? nextCodeFromMap;
    const prevName =
      stationNames[prevCode] ?? prevStop?.station_name ?? prevCode ?? '—';
    const nextName =
      stationNames[nextCode] ?? nextStop?.station_name ?? nextCode ?? '—';

    const curKm =
      selectedMapTrain?.curKm ||
      (prevStop ? Math.round(prevStop.distance) : 0);
    const nextKm =
      selectedMapTrain?.nextKm ||
      (nextStop ? Math.round(nextStop.distance) : curKm);
    const distToNext = nextKm > curKm ? Math.max(0, nextKm - curKm) : null;
    const progressPct =
      totalKm > 0 ? Math.max(0, Math.min(100, (curKm / totalKm) * 100)) : 0;

    return {
      originCode: liveStatus?.source_station ?? facts?.from?.code ?? route?.fromCode ?? '',
      destCode: liveStatus?.destination_station ?? facts?.to?.code ?? route?.toCode ?? '',
      prevCode,
      prevName,
      prevTime:
        prevStop?.actual_departure_time ||
        prevStop?.actual_arrival_time ||
        prevStop?.sch_departure_time ||
        '',
      prevDelay: prevStop?.delay_in_departure ?? prevStop?.delay_in_arrival ?? 0,
      prevPf: prevStop?.platform || prevStop?.platform_info?.[0]?.platform_number || '',
      nextCode,
      nextName,
      nextTime:
        nextStop?.actual_arrival_time ||
        nextStop?.sch_arrival_time ||
        nextStop?.actual_departure_time ||
        '',
      nextPf: nextStop?.platform || nextStop?.platform_info?.[0]?.platform_number || '',
      curKm: Math.round(curKm),
      totalKm: Math.round(totalKm),
      distToNext: distToNext !== null ? distToNext.toFixed(1) : null,
      progressPct,
      atStation:
        selectedTrainLive?.speedKmh === 0 && Boolean(liveStatus?.departedCurStn === false),
    };
  }, [liveStatus, facts, route, selectedMapTrain, stationNames, selectedTrainLive]);

  const handleToggleCategory = (cat: TrainClassGroup) => {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        if (next.size > 1) next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const is3DView = cameraMode !== 'map' && Boolean(selectedTrainNo);
  const currentDelay = liveStatus?.delay ?? selectedMapTrain?.delayMins ?? 0;
  const visibleTrainCount = useMemo(
    () => trains.filter((t) => activeCategories.has(t.category) && (!onlyLiveGps || t.isLive)).length,
    [trains, activeCategories, onlyLiveGps],
  );
  const metaInfo = TRAIN_CATEGORY_META[selectedCategory];

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#05122b]">
      {/* FULL-SCREEN REAL WORLD 3D SATELLITE + TERRAIN + OSM BUILDINGS + LIVE TRAINS ENGINE */}
      <RealMapEngine
        trains={trains}
        activeCategories={activeCategories}
        onlyLiveGps={onlyLiveGps}
        selectedTrainNo={selectedTrainNo}
        selectedTrainLive={selectedTrainLive}
        selectedRoute={route}
        cameraMode={cameraMode}
        mapStyle={mapStyle}
        showRadarOverlay={showRadarOverlay}
        showBuildings3D={showBuildings3D}
        onPickTrain={(t) => selectTrain(t.trainNo, is3DView ? '3d' : 'map')}
      />

      {/* TOP FLOATING COMMAND BAR */}
      <header className="pointer-events-none absolute top-0 left-0 right-0 z-30 p-3 sm:p-4 pt-safe flex flex-wrap items-start justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-2 max-w-full">
          <button
            onClick={() => {
              setSelectedTrainNo(null);
              setCameraMode('map');
              setMapStyle('radar');
            }}
            className="glass-pill h-10 px-3 rounded-2xl flex items-center gap-2 hover:border-sky-400/50 transition cursor-pointer shrink-0"
            title="SeeMyTrain — Reset to India Live Radar"
          >
            <span className="h-6 w-6 rounded-lg bg-gradient-to-br from-sky-400 to-blue-600 flex items-center justify-center shadow">
              <TrainFront className="h-3.5 w-3.5 text-white" />
            </span>
            <span className="text-sm font-extrabold tracking-tight text-white">
              See<span className="text-sky-400">My</span>Train
            </span>
          </button>

          <button
            onClick={() => {
              setSearchTab('train');
              setSearchOpen(true);
            }}
            className="glass-pill h-10 px-3.5 rounded-2xl flex items-center gap-2 text-xs sm:text-sm text-slate-300 hover:text-white hover:border-sky-400/60 transition cursor-pointer min-w-[165px] sm:min-w-[260px]"
          >
            <Search className="h-4 w-4 text-sky-400 shrink-0" />
            <span className="truncate">Train, Route, PNR or Station…</span>
          </button>

          <div className="hidden md:flex glass-pill h-10 px-3 rounded-2xl items-center gap-2 text-xs">
            {feedLoading && trains.length === 0 ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
            ) : (
              <span className="relative flex h-2 w-2">
                <span className="animate-radar-pulse absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
              </span>
            )}
            <span className="font-mono-num font-bold text-white">
              {visibleTrainCount.toLocaleString('en-IN')}
            </span>
            <span className="text-slate-400">
              {meta.live ? `(${meta.live.toLocaleString('en-IN')} GPS live)` : 'live'}
            </span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <div className="glass-pill h-9 p-0.5 rounded-full flex items-center">
            {MAP_STYLES.map((s) => (
              <button
                key={s.id}
                onClick={() => setMapStyle(s.id)}
                className={`px-2.5 h-8 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  mapStyle === s.id
                    ? 'bg-sky-500 text-white shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowBuildings3D((v) => !v)}
            className={`glass-pill h-9 px-2.5 rounded-full hidden sm:flex items-center gap-1 text-[11px] font-semibold transition cursor-pointer ${
              showBuildings3D ? 'text-sky-300 border-sky-400/50' : 'text-slate-400'
            }`}
            title="Toggle 3D OpenStreetMap Buildings"
          >
            <Building2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">3D</span>
          </button>

          <button
            onClick={() => setOnlyLiveGps((v) => !v)}
            className={`glass-pill h-9 px-2.5 rounded-full hidden sm:flex items-center gap-1 text-[11px] font-semibold transition cursor-pointer ${
              onlyLiveGps ? 'text-emerald-300 border-emerald-400/50 bg-emerald-500/15' : 'text-slate-300'
            }`}
            title="Show only confirmed GPS-live trains"
          >
            <Globe2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">GPS</span>
          </button>

          {is3DView && (
            <>
              <button
                onClick={() => setShowRadarOverlay((v) => !v)}
                className={`glass-pill h-9 w-9 rounded-full flex items-center justify-center transition cursor-pointer ${
                  showRadarOverlay ? 'text-sky-300 border-sky-400/50 bg-sky-500/15' : 'text-slate-300'
                }`}
                title="Toggle 360° FSD Radar & Path Overlay"
              >
                <Radar className="h-4 w-4" />
              </button>
              <button
                onClick={() => trainAudio.playHorn()}
                className="glass-pill h-9 w-9 rounded-full hidden sm:flex items-center justify-center text-amber-300 hover:border-amber-400/50 transition cursor-pointer"
                title="Indian Railways Horn"
              >
                <Bell className="h-4 w-4" />
              </button>
              <button
                onClick={handleShare}
                className="glass-pill h-9 w-9 rounded-full hidden sm:flex items-center justify-center text-slate-200 hover:text-white transition cursor-pointer"
                title="Copy live share link"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Share2 className="h-4 w-4" />}
              </button>
            </>
          )}

          <button
            onClick={loadLiveNetwork}
            className="glass-pill h-9 w-9 rounded-full flex items-center justify-center text-slate-200 hover:text-white transition cursor-pointer"
            title="Refresh live train feed"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${feedLoading ? 'animate-spin text-sky-400' : ''}`} />
          </button>
        </div>
      </header>

      {/* REAL API ERROR / UNBLOCK BANNER */}
      {feedError && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-40 max-w-md w-[92vw] glass-panel rounded-2xl p-3.5 border border-rose-500/40 text-xs text-rose-200 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-white">Live feed unavailable</div>
              <div>{feedError.msg}</div>
              {feedError.unblockUrl && (
                <a
                  href={feedError.unblockUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sky-300 underline font-semibold"
                >
                  Unblock access on Loko <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick PNR / Route Chips on Mobile when no train selected */}
      {!selectedTrainNo && (
        <div className="pointer-events-none fixed left-3 bottom-24 z-20 flex sm:hidden flex-col gap-1.5">
          <button
            onClick={() => {
              setSearchTab('pnr');
              setSearchOpen(true);
            }}
            className="pointer-events-auto glass-pill rounded-full px-3 py-1.5 text-[11px] font-semibold text-sky-200"
          >
            Check PNR
          </button>
          <button
            onClick={() => {
              setSearchTab('route');
              setSearchOpen(true);
            }}
            className="pointer-events-auto glass-pill rounded-full px-3 py-1.5 text-[11px] font-semibold text-slate-200"
          >
            Find Route
          </button>
        </div>
      )}

      {/* BOTTOM FLOATING COCKPIT WITH PREV / LIVE / NEXT STATIONS */}
      <footer className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 p-2.5 sm:p-4 pb-safe flex flex-col items-center gap-1.5">
        {selectedTrainNo && (
          <div className="pointer-events-auto glass-panel rounded-3xl px-3.5 py-2.5 sm:px-4 sm:py-3 w-full max-w-2xl space-y-2">
            {/* Row 1: Train identity + actions */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2 flex-wrap">
                <span
                  className="font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded-md shrink-0"
                  style={{ background: metaInfo.badgeBg, color: metaInfo.badgeText }}
                >
                  {selectedTrainNo}
                </span>
                <span className="text-xs sm:text-sm font-bold text-white truncate max-w-[165px] sm:max-w-[290px]">
                  {selectedTrainName || (detailLoading ? 'Loading…' : `Train ${selectedTrainNo}`)}
                </span>
                {selectedMapTrain?.isLive && (
                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                    GPS Live
                  </span>
                )}
                <span
                  className={`text-[10px] font-semibold shrink-0 ${
                    currentDelay <= 1 ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {delayText(currentDelay)}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setDetailOpen(true)}
                  className="glass-pill h-8 px-2.5 rounded-xl flex items-center gap-1 text-[11px] font-semibold text-white hover:border-sky-400/50 transition cursor-pointer"
                  title="Full Live Stops, Coach Position & Seat Map"
                >
                  <List className="h-3.5 w-3.5 text-sky-400" />
                  <span>Stops</span>
                </button>
                {!is3DView && selectedTrainLive && (
                  <button
                    onClick={() => {
                      setCameraMode('chase');
                      setMapStyle('satellite');
                    }}
                    className="bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 h-8 px-3 rounded-xl flex items-center gap-1 text-[11px] font-bold text-white shadow-lg shadow-sky-500/30 transition cursor-pointer"
                  >
                    <Box className="h-3.5 w-3.5" />
                    <span>3D</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    setSelectedTrainNo(null);
                    setCameraMode('map');
                  }}
                  className="h-8 w-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                  title="Close selected train"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Row 2: Live Journey Progress Bar (Origin -> Current -> Dest) */}
            {journeyInfo.totalKm > 0 && (
              <div className="flex items-center gap-2 text-[10px] font-mono-num text-slate-400">
                <span className="shrink-0 font-semibold text-slate-300">
                  {journeyInfo.originCode || 'SRC'}
                </span>
                <div className="relative flex-1 h-1.5 rounded-full bg-white/12 overflow-hidden">
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-700"
                    style={{ width: `${journeyInfo.progressPct}%` }}
                  />
                </div>
                <span className="shrink-0 text-sky-300">
                  {journeyInfo.curKm}/{journeyInfo.totalKm} km
                </span>
                <span className="shrink-0 font-semibold text-slate-300">
                  {journeyInfo.destCode || 'DST'}
                </span>
              </div>
            )}

            {/* Row 3: PREV STATION | LIVE SPEED | NEXT STATION (with ETA & PF!) */}
            <button
              onClick={() => setDetailOpen(true)}
              className="w-full text-left grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-2.5 py-2 rounded-2xl bg-slate-950/55 border border-white/10 hover:border-sky-400/35 transition cursor-pointer"
              title="Tap for full live schedule & coach positions"
            >
              {/* Previous / Last Passed Station */}
              <div className="min-w-0">
                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  {journeyInfo.atStation ? 'At Station' : 'Prev'}
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {journeyInfo.prevName}
                </div>
                <div className="font-mono-num text-[10px] text-slate-300 flex items-center gap-1 truncate">
                  {journeyInfo.prevTime && <span>{journeyInfo.prevTime}</span>}
                  {journeyInfo.prevCode && (
                    <span className="text-slate-500">· {journeyInfo.prevCode}</span>
                  )}
                  {journeyInfo.prevPf && (
                    <span className="text-slate-400">· PF {journeyInfo.prevPf}</span>
                  )}
                </div>
              </div>

              {/* Center Live Speed Badge */}
              <div className="shrink-0 px-2.5 py-1 rounded-xl bg-sky-500/15 border border-sky-400/30 text-center">
                <div className="font-mono-num text-sm sm:text-base font-extrabold text-sky-300 leading-none">
                  {selectedTrainLive ? selectedTrainLive.speedKmh : '—'}
                </div>
                <div className="text-[9px] font-semibold text-slate-300 mt-0.5">
                  km/h
                </div>
              </div>

              {/* Next Station with ETA & Platform */}
              <div className="min-w-0 text-right">
                <div className="text-[9px] font-bold uppercase tracking-wider text-sky-300">
                  Next {journeyInfo.distToNext ? `· ${journeyInfo.distToNext} km` : ''}
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {journeyInfo.nextName}
                </div>
                <div className="font-mono-num text-[10px] text-slate-300 flex items-center justify-end gap-1 truncate">
                  {journeyInfo.nextTime && (
                    <span className="text-emerald-300 font-semibold">{journeyInfo.nextTime}</span>
                  )}
                  {journeyInfo.nextPf && (
                    <span className="px-1 rounded bg-white/10 text-amber-200 font-bold">
                      PF {journeyInfo.nextPf}
                    </span>
                  )}
                  {!journeyInfo.nextPf && journeyInfo.nextCode && (
                    <span className="text-slate-500">{journeyInfo.nextCode}</span>
                  )}
                </div>
              </div>
            </button>

            {detailErr && (
              <div className="text-[11px] text-rose-300 text-center">{detailErr}</div>
            )}

            {/* Row 4: 7 Camera Angle Pills (Compact so all fit cleanly on mobile!) */}
            {selectedTrainLive && (
              <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar pt-1 border-t border-white/10">
                {CAMERA_MODES.map(({ id, label, icon: Icon }) => {
                  const active = cameraMode === id;
                  return (
                    <button
                      key={id}
                      onClick={() => {
                        setCameraMode(id);
                        if (id !== 'map' && mapStyle === 'radar') setMapStyle('satellite');
                      }}
                      className={`flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap transition cursor-pointer shrink-0 ${
                        active
                          ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                          : 'text-slate-300 hover:text-white hover:bg-white/10 border border-transparent'
                      }`}
                    >
                      <Icon className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Category Filter Legend (only shown in India Radar Map mode) */}
        {!is3DView && (
          <div className="pointer-events-auto glass-pill rounded-full px-2 py-1 flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
            {ALL_CATEGORIES.map((cat) => {
              const info = TRAIN_CATEGORY_META[cat];
              const active = activeCategories.has(cat);
              return (
                <button
                  key={cat}
                  onClick={() => handleToggleCategory(cat)}
                  className={`flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                    active ? 'text-slate-100 bg-white/10' : 'text-slate-500 opacity-50'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: info.color,
                      boxShadow: active ? `0 0 8px ${info.glow}` : 'none',
                    }}
                  />
                  <span>{info.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* REQUIRED VISIBLE ATTRIBUTION BAR */}
        <div className="pointer-events-auto text-[10px] sm:text-[11px] text-slate-300/90 bg-slate-950/65 backdrop-blur-md px-3 py-0.5 rounded-full border border-white/10 flex flex-wrap items-center justify-center gap-x-2">
          <span>
            Train data by{' '}
            <a
              href="https://loko.devh.in"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-300 hover:underline font-semibold"
            >
              Loko
            </a>
          </span>
          <span className="text-slate-500">·</span>
          <span>© Esri · OpenStreetMap · OpenFreeMap</span>
        </div>
      </footer>

      <SearchModal
        open={searchOpen}
        initialTab={searchTab}
        onClose={() => setSearchOpen(false)}
        onSelectTrain={(no, mode, name) => selectTrain(no, mode, name)}
        onOpenStationBoard={(code) => setBoardStationCode(code)}
      />

      {selectedTrainNo && (
        <TrainDetailSheet
          open={detailOpen}
          trainNo={selectedTrainNo}
          trainName={selectedTrainName}
          category={selectedCategory}
          liveStatus={liveStatus}
          route={route}
          facts={facts}
          coaches={coaches}
          stationNames={stationNames}
          loading={detailLoading}
          onClose={() => setDetailOpen(false)}
        />
      )}

      <StationBoardSheet
        stationCode={boardStationCode}
        onClose={() => setBoardStationCode(null)}
        onSelectTrain={(no, mode, name) => selectTrain(no, mode, name)}
      />
    </div>
  );
}

export default App;
