import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Box,
  Building2,
  Camera,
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
  Check,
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
  { id: 'map', label: 'India Map', icon: MapIcon },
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
  // Live India network state
  const [trains, setTrains] = useState<LiveMapTrain[]>([]);
  const [meta, setMeta] = useState<LiveMapMeta>({});
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<{ msg: string; unblockUrl?: string } | null>(null);

  // Filters & view state
  const [activeCategories, setActiveCategories] = useState<Set<TrainClassGroup>>(
    () => new Set(ALL_CATEGORIES),
  );
  const [onlyLiveGps, setOnlyLiveGps] = useState(false);
  const [mapStyle, setMapStyle] = useState<MapStyleMode>('radar');
  const [showBuildings3D, setShowBuildings3D] = useState(true);
  const [showRadarOverlay, setShowRadarOverlay] = useState(true);
  const [cameraMode, setCameraMode] = useState<CameraMode>('map');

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

      // Match train from live map feed if present for dayOffset hint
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
          // If not started today, retry yesterday's overnight run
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
        statusVal?.days_schedule?.slice(0, 60).forEach((s) => codes.add(s.station_code));
        if (codes.size > 0) {
          resolveNames(Array.from(codes), [clean])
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
    const params = new URLSearchParams(window.location.search);
    const t = params.get('train');
    const m = params.get('mode') === '3d' ? '3d' : 'map';
    const st = params.get('station');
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
    const coachCodes = coaches?.coaches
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
        {/* Left: Brand + Search Trigger */}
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

          {/* Real live network counter pill */}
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

        {/* Right: Map Style / 3D / Refresh Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {/* Map Style Selector */}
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
        <div className="pointer-events-none fixed left-3 bottom-20 sm:bottom-24 z-20 flex sm:hidden flex-col gap-1.5">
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

      {/* BOTTOM FLOATING COCKPIT / RADAR LEGEND */}
      <footer className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 p-2.5 sm:p-4 pb-safe flex flex-col items-center gap-2">
        {/* Selected Train Live Card & 3D Camera Bar */}
        {selectedTrainNo && (
          <div className="pointer-events-auto glass-panel rounded-3xl px-3.5 py-3 sm:px-4 sm:py-3.5 w-full max-w-2xl space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md"
                    style={{ background: metaInfo.badgeBg, color: metaInfo.badgeText }}
                  >
                    {selectedTrainNo}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-white truncate">
                    {selectedTrainName || (detailLoading ? 'Loading live train…' : `Train ${selectedTrainNo}`)}
                  </span>
                  {selectedMapTrain?.isLive && (
                    <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                      GPS Live
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-300">
                  <span className="font-mono-num font-bold text-sky-300">
                    {selectedTrainLive ? `${selectedTrainLive.speedKmh} km/h` : '—'}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className={currentDelay <= 1 ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-semibold'}>
                    {delayText(currentDelay)}
                  </span>
                  {(liveStatus?.curStn || selectedMapTrain?.curStn) && (
                    <>
                      <span className="text-slate-500">·</span>
                      <span className="truncate">
                        {stationNames[liveStatus?.curStn ?? selectedMapTrain?.curStn ?? ''] ??
                          liveStatus?.curStn ??
                          selectedMapTrain?.curStn}
                        {selectedMapTrain?.nextStn
                          ? ` → ${stationNames[selectedMapTrain.nextStn] ?? selectedMapTrain.nextStn}`
                          : ''}
                      </span>
                    </>
                  )}
                  {detailErr && <span className="text-rose-300">{detailErr}</span>}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setDetailOpen(true)}
                  className="glass-pill h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold text-white hover:border-sky-400/50 transition cursor-pointer"
                >
                  <List className="h-3.5 w-3.5 text-sky-400" />
                  <span className="hidden sm:inline">Details</span>
                </button>
                {!is3DView && selectedTrainLive && (
                  <button
                    onClick={() => {
                      setCameraMode('chase');
                      setMapStyle('satellite');
                    }}
                    className="bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 h-9 px-3.5 rounded-xl flex items-center gap-1.5 text-xs font-bold text-white shadow-lg shadow-sky-500/30 transition cursor-pointer"
                  >
                    <Box className="h-3.5 w-3.5" />
                    <span>3D Follow</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    setSelectedTrainNo(null);
                    setCameraMode('map');
                  }}
                  className="h-9 w-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                  title="Close selected train"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 7 Real-World 3D Camera Pills */}
            {selectedTrainLive && (
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-2 border-t border-white/10">
                {CAMERA_MODES.map(({ id, label, icon: Icon }) => {
                  const active = cameraMode === id;
                  return (
                    <button
                      key={id}
                      onClick={() => {
                        setCameraMode(id);
                        if (id !== 'map' && mapStyle === 'radar') setMapStyle('satellite');
                      }}
                      className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition cursor-pointer shrink-0 ${
                        active
                          ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                          : 'text-slate-300 hover:text-white hover:bg-white/10 border border-transparent'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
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

        {/* REQUIRED VISIBLE ATTRIBUTION BAR (Always visible without opening any menu!) */}
        <div className="pointer-events-auto text-[10px] sm:text-[11px] text-slate-300/90 bg-slate-950/65 backdrop-blur-md px-3 py-1 rounded-full border border-white/10 flex flex-wrap items-center justify-center gap-x-2">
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
          <span>© OpenStreetMap · OpenFreeMap · EOxCloudless</span>
        </div>
      </footer>

      {/* UNIFIED REAL SEARCH MODAL (Train / Route / PNR / Station Board) */}
      <SearchModal
        open={searchOpen}
        initialTab={searchTab}
        onClose={() => setSearchOpen(false)}
        onSelectTrain={(no, mode, name) => selectTrain(no, mode, name)}
        onOpenStationBoard={(code) => setBoardStationCode(code)}
      />

      {/* REAL TRAIN DETAILS, LIVE STOPS, COACH ORDER, SEAT PLANS & FACTS */}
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

      {/* LIVE STATION ARRIVALS & DEPARTURES BOARD */}
      <StationBoardSheet
        stationCode={boardStationCode}
        onClose={() => setBoardStationCode(null)}
        onSelectTrain={(no, mode, name) => selectTrain(no, mode, name)}
      />
    </div>
  );
}

export default App;
