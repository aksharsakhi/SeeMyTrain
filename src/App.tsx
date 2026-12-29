import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Sparkles,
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
  isAbortError,
  isValidIndiaCoord,
  LokoApiError,
  resolveNames,
} from './services/lokoApi';
import { trainAudio } from './utils/audio';
import { RealMapEngine } from './components/RealMapEngine';
import { SearchModal } from './components/SearchModal';
import { TrainDetailSheet } from './components/TrainDetailSheet';
import { StationBoardSheet } from './components/StationBoardSheet';
import { DEFAULT_FX_CONFIG, resolveMood, type FxConfig, type FxMood } from './types/fx';

const ALL_CATEGORIES: TrainClassGroup[] = [
  'vande_bharat',
  'rajdhani',
  'shatabdi',
  'superfast',
  'express',
  'passenger',
  'suburban',
  'special',
  'other',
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

function formatDelayStatus(
  delayMins: number | null,
  runningStatus?: string,
): { text: string; colorClass: string } {
  const rs = (runningStatus ?? '').toLowerCase();
  if (rs.includes('cancel')) return { text: 'Cancelled', colorClass: 'text-rose-400' };
  if (rs.includes('not_started')) return { text: 'Not started', colorClass: 'text-slate-300' };
  if (delayMins === null) return { text: '—', colorClass: 'text-slate-400' };
  if (delayMins < 0) return { text: `${Math.abs(delayMins)}m early`, colorClass: 'text-sky-300' };
  if (delayMins <= 1) return { text: 'On Time', colorClass: 'text-emerald-400' };
  const h = Math.floor(delayMins / 60);
  const m = delayMins % 60;
  return {
    text: h > 0 ? (m > 0 ? `+${h}h ${m}m late` : `+${h}h late`) : `+${m}m late`,
    colorClass: 'text-amber-300',
  };
}

export function App() {
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialIs3D = initialParams.get('mode') === '3d';
  const urlMountedRef = useRef(false);

  // Live India network state
  const [trains, setTrains] = useState<LiveMapTrain[]>([]);
  const [trainsFetchedAt, setTrainsFetchedAt] = useState<number>(() => Date.now());
  const trainsRef = useRef<LiveMapTrain[]>([]);
  useEffect(() => {
    trainsRef.current = trains;
  }, [trains]);

  const [meta, setMeta] = useState<LiveMapMeta>({});
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<{ msg: string; unblockUrl?: string } | null>(null);
  const feedReqIdRef = useRef(0);
  const feedAbortRef = useRef<AbortController | null>(null);

  // Filters & view state
  const [activeCategories, setActiveCategories] = useState<Set<TrainClassGroup>>(
    () => new Set(ALL_CATEGORIES),
  );
  const [onlyLiveGps, setOnlyLiveGps] = useState(false);
  const [mapStyle, setMapStyle] = useState<MapStyleMode>(initialIs3D ? 'satellite' : 'radar');
  const [showBuildings3D, setShowBuildings3D] = useState(false);
  const [showRadarOverlay, setShowRadarOverlay] = useState(true);
  const [fxConfig, setFxConfig] = useState<FxConfig>(DEFAULT_FX_CONFIG);
  const [fxOpen, setFxOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>(initialIs3D ? 'chase' : 'map');
  const [resetSignal, setResetSignal] = useState(0);

  // Selected train live deep data
  const [selectedTrainNo, setSelectedTrainNo] = useState<string | null>(null);
  const [selectedDayOffset, setSelectedDayOffset] = useState<number | null>(null);
  const [selectedTrainName, setSelectedTrainName] = useState('');
  const [liveStatus, setLiveStatus] = useState<LiveStatusResponse | null>(null);
  const [route, setRoute] = useState<TrainRouteData | null>(null);
  const [facts, setFacts] = useState<TrainFacts | null>(null);
  const [coaches, setCoaches] = useState<CoachCompositionResponse | null>(null);
  const [stationNames, setStationNames] = useState<Record<string, string>>({});
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailErr, setDetailErr] = useState<string | null>(null);
  const selectReqIdRef = useRef(0);
  const selectAbortRef = useRef<AbortController | null>(null);

  // Modals & sheets
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTab, setSearchTab] = useState<'train' | 'route' | 'pnr' | 'station'>('train');
  const [detailOpen, setDetailOpen] = useState(false);
  const [boardStationCode, setBoardStationCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadLiveNetwork = useCallback(async (bypassCache = false) => {
    feedAbortRef.current?.abort();
    const ctrl = new AbortController();
    feedAbortRef.current = ctrl;
    const reqId = ++feedReqIdRef.current;

    setFeedLoading(true);
    try {
      const res = await fetchLiveMap({ bypassCache, signal: ctrl.signal });
      if (reqId !== feedReqIdRef.current || ctrl.signal.aborted) return;
      setTrains(res.trains);
      setTrainsFetchedAt(res.fetchedAt);
      setMeta(res.meta);
      setFeedError(null);
    } catch (e) {
      if (reqId !== feedReqIdRef.current || isAbortError(e)) return;
      // Only show full blocking banner when we have zero cached trains
      if (trainsRef.current.length === 0) {
        setFeedError({
          msg: e instanceof Error ? e.message : 'Unable to reach live Indian Railways feed.',
          unblockUrl: e instanceof LokoApiError ? e.unblockUrl : undefined,
        });
      }
    } finally {
      if (reqId === feedReqIdRef.current) setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLiveNetwork(false);
    const id = window.setInterval(() => {
      if (!document.hidden) loadLiveNetwork(false);
    }, 60_000);
    return () => {
      window.clearInterval(id);
      feedAbortRef.current?.abort();
    };
  }, [loadLiveNetwork]);

  const clearSelection = useCallback((resetToIndia = false) => {
    selectAbortRef.current?.abort();
    selectReqIdRef.current++;
    setSelectedTrainNo(null);
    setSelectedDayOffset(null);
    setSelectedTrainName('');
    setLiveStatus(null);
    setRoute(null);
    setFacts(null);
    setCoaches(null);
    setDetailErr(null);
    setDetailLoading(false);
    setDetailOpen(false);
    setFxOpen(false);
    setCameraMode('map');
    if (resetToIndia) {
      setMapStyle('radar');
      setResetSignal((n) => n + 1);
    }
  }, []);

  // Select any train cleanly with AbortController + request ID + progressive per-endpoint rendering!
  const selectTrain = useCallback(
    async (
      trainNo: string,
      mode: '3d' | 'map' = 'map',
      opts?: { hintName?: string; startDate?: string; dayOffset?: number; keepCamera?: boolean },
    ) => {
      const clean = trainNo.trim();
      if (!clean) return;

      selectAbortRef.current?.abort();
      const ctrl = new AbortController();
      selectAbortRef.current = ctrl;
      const reqId = ++selectReqIdRef.current;

      setSelectedTrainNo(clean);
      setSelectedDayOffset(typeof opts?.dayOffset === 'number' ? opts.dayOffset : null);
      setSelectedTrainName(opts?.hintName ?? '');
      setDetailErr(null);
      setDetailLoading(true);
      setRoute(null);
      setLiveStatus(null);
      setFacts(null);
      setCoaches(null);

      if (!opts?.keepCamera) {
        if (mode === '3d') {
          setCameraMode('chase');
          setMapStyle((prev) => (prev === 'radar' ? 'satellite' : prev));
        } else {
          setCameraMode('map');
        }
      }

      const mapEntry =
        (typeof opts?.dayOffset === 'number'
          ? trainsRef.current.find((t) => t.trainNo === clean && t.dayOffset === opts.dayOffset)
          : undefined) ?? trainsRef.current.find((t) => t.trainNo === clean);

      const startDate =
        opts?.startDate || getISTDateString(mapEntry ? -Math.max(0, mapEntry.dayOffset) : 0);

      let pending = 4;
      const doneOne = () => {
        pending--;
        if (pending <= 0 && reqId === selectReqIdRef.current) setDetailLoading(false);
      };
      let routeFailed = false;
      let statusFailed = false;

      const resolveCodesChunked = (codes: string[]) => {
        const uniq = Array.from(new Set(codes.filter(Boolean)));
        for (let i = 0; i < uniq.length; i += 80) {
          resolveNames(uniq.slice(i, i + 80), i === 0 ? [clean] : [], ctrl.signal)
            .then((resolved) => {
              if (reqId !== selectReqIdRef.current) return;
              setStationNames((prev) => ({ ...prev, ...resolved.stations }));
              if (resolved.trains[clean]) setSelectedTrainName(resolved.trains[clean]);
            })
            .catch(() => {});
        }
      };

      // Update each response IMMEDIATELY as it arrives (progressive, zero blocking!)
      fetchTrainRoute(clean, ctrl.signal)
        .then((val) => {
          if (reqId !== selectReqIdRef.current) return;
          setRoute(val);
          if (val.trainName) setSelectedTrainName(val.trainName);
        })
        .catch((e) => {
          if (!isAbortError(e)) routeFailed = true;
        })
        .finally(doneOne);

      fetchTrainLiveStatus(clean, startDate, { signal: ctrl.signal })
        .then(async (statusVal) => {
          if (reqId !== selectReqIdRef.current) return;
          let finalStatus = statusVal;
          // If train hasn't started today & wasn't on live map, probe yesterday/-2 for multi-day runs
          if (statusVal.running_status === 'not_started' && !mapEntry && !opts?.startDate) {
            for (const offset of [-1, -2]) {
              try {
                const retry = await fetchTrainLiveStatus(clean, getISTDateString(offset), {
                  signal: ctrl.signal,
                });
                if (reqId !== selectReqIdRef.current) return;
                if (retry.running_status === 'running') {
                  finalStatus = retry;
                  break;
                }
              } catch {
                // ignore
              }
            }
          }
          if (reqId !== selectReqIdRef.current) return;
          setLiveStatus(finalStatus);
          if (finalStatus.train_name) setSelectedTrainName(finalStatus.train_name);

          const codes: string[] = [];
          if (mapEntry?.curStn) codes.push(mapEntry.curStn);
          if (mapEntry?.nextStn) codes.push(mapEntry.nextStn);
          if (finalStatus.curStn) codes.push(finalStatus.curStn);
          if (finalStatus.source_station) codes.push(finalStatus.source_station);
          if (finalStatus.destination_station) codes.push(finalStatus.destination_station);
          finalStatus.days_schedule?.forEach((s) => codes.push(s.station_code));
          resolveCodesChunked(codes);
        })
        .catch((e) => {
          if (!isAbortError(e)) statusFailed = true;
        })
        .finally(() => {
          doneOne();
          if (routeFailed && statusFailed && reqId === selectReqIdRef.current) {
            setDetailErr('Could not load live telemetry for this train.');
          }
        });

      fetchTrainFacts(clean, ctrl.signal)
        .then((val) => {
          if (reqId !== selectReqIdRef.current) return;
          setFacts(val);
          if (val.train_name) setSelectedTrainName(val.train_name);
        })
        .catch(() => {})
        .finally(doneOne);

      fetchTrainCoaches(clean, mapEntry?.curStn || undefined, startDate, ctrl.signal)
        .then((val) => {
          if (reqId !== selectReqIdRef.current) return;
          setCoaches(val);
        })
        .catch(() => {})
        .finally(doneOne);
    },
    [],
  );

  // Sync Escape key to dismiss FX popover cleanly
  useEffect(() => {
    if (!fxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fxOpen]);

  // Sync deep-link query params once on mount
  useEffect(() => {
    const t = initialParams.get('train');
    const m = initialParams.get('mode') === '3d' ? '3d' : 'map';
    const st = initialParams.get('station');
    if (st) setBoardStationCode(st.toUpperCase());
    if (t) selectTrain(t, m);
    urlMountedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update shareable URL cleanly (never clobbers initial deep-link params!)
  useEffect(() => {
    if (!urlMountedRef.current) return;
    const url = new URL(window.location.href);
    if (selectedTrainNo) {
      url.searchParams.set('train', selectedTrainNo);
      url.searchParams.set('mode', cameraMode === 'map' ? 'map' : '3d');
    } else {
      url.searchParams.delete('train');
      url.searchParams.delete('mode');
    }
    if (boardStationCode) url.searchParams.set('station', boardStationCode);
    else url.searchParams.delete('station');
    window.history.replaceState({}, '', url.toString());
  }, [selectedTrainNo, cameraMode, boardStationCode]);

  const selectedMapTrain = useMemo(() => {
    if (!selectedTrainNo) return null;
    if (selectedDayOffset !== null) {
      const exact = trains.find(
        (t) => t.trainNo === selectedTrainNo && t.dayOffset === selectedDayOffset,
      );
      if (exact) return exact;
    }
    return trains.find((t) => t.trainNo === selectedTrainNo) ?? null;
  }, [selectedTrainNo, selectedDayOffset, trains]);

  // Resolve any newly appearing curStn/nextStn codes from 60s polls
  useEffect(() => {
    if (!selectedMapTrain) return;
    const missing = [selectedMapTrain.curStn, selectedMapTrain.nextStn].filter(
      (c) => c && !stationNames[c],
    );
    if (missing.length === 0) return;
    resolveNames(missing, [])
      .then((res) => setStationNames((prev) => ({ ...prev, ...res.stations })))
      .catch(() => {});
  }, [selectedMapTrain?.curStn, selectedMapTrain?.nextStn, stationNames]);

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
    const hasMapCoord =
      selectedMapTrain && isValidIndiaCoord(selectedMapTrain.lat, selectedMapTrain.lng);
    const hasStatusCoord =
      liveStatus && isValidIndiaCoord(liveStatus.lat, liveStatus.lng);
    const stop0 = route?.stops?.[0];
    const hasStopCoord = stop0 && isValidIndiaCoord(stop0.lat, stop0.lng);

    const lat = hasMapCoord
      ? selectedMapTrain.lat
      : hasStatusCoord
        ? liveStatus.lat!
        : hasStopCoord
          ? stop0.lat
          : null;
    const lng = hasMapCoord
      ? selectedMapTrain.lng
      : hasStatusCoord
        ? liveStatus.lng!
        : hasStopCoord
          ? stop0.lng
          : null;

    if (lat === null || lng === null) return null;

    const coachCount =
      coaches?.coaches?.filter(
        (c) => (c.kind ?? '').toLowerCase() !== 'engine' && c.code !== 'LOCO',
      ).length || 0;

    return {
      trainNo: selectedTrainNo,
      lat,
      lng,
      bearing: hasMapCoord ? selectedMapTrain.bearing : null,
      speedKmh: hasMapCoord ? selectedMapTrain.speed : 0,
      isMovingLive: Boolean(hasMapCoord && selectedMapTrain.speed > 0),
      category: selectedCategory,
      coachCount,
    };
  }, [selectedTrainNo, liveStatus, selectedMapTrain, route, coaches, selectedCategory]);

  // Accurate PREV / LIVE / NEXT station & journey progress (handles origin, passing stns, loops, terminus!)
  const journeyInfo = useMemo(() => {
    const allSched = liveStatus?.days_schedule ?? [];
    const stops = allSched.filter((s) => s.stops !== false);
    const rs = (liveStatus?.running_status ?? '').toLowerCase();

    const totalKm =
      (liveStatus?.distance && liveStatus.distance > 0 ? liveStatus.distance : 0) ||
      (facts?.distance_km && facts.distance_km > 0 ? facts.distance_km : 0) ||
      (route?.distanceKm && route.distanceKm > 0 ? route.distanceKm : 0) ||
      (stops.length > 0 ? stops[stops.length - 1].distance : 0);

    const curCode = liveStatus?.curStn || selectedMapTrain?.curStn || '';
    const refKm = selectedMapTrain?.curKm ?? 0;

    // Locate closest matching scheduled stop index (handles loop/reversal duplicates + passing stations!)
    let curStopIdx = -1;
    if (stops.length > 0) {
      if (curCode) {
        let bestScore = Infinity;
        for (let i = 0; i < stops.length; i++) {
          if (stops[i].station_code !== curCode) continue;
          const distDiff = refKm > 0 ? Math.abs(stops[i].distance - refKm) : i;
          if (distDiff < bestScore) {
            bestScore = distDiff;
            curStopIdx = i;
          }
        }
      }
      if (curStopIdx === -1) {
        // Passing station or unreported code — find last departed stop by km or departed flag
        for (let i = stops.length - 1; i >= 0; i--) {
          if (stops[i].departed || (refKm > 0 && stops[i].distance <= refKm)) {
            curStopIdx = i;
            break;
          }
        }
      }
      if (curStopIdx === -1) curStopIdx = 0;
    }

    const isAtTerminus =
      stops.length > 0 &&
      curStopIdx === stops.length - 1 &&
      (rs.includes('end') ||
        rs.includes('complete') ||
        liveStatus?.departedCurStn === false ||
        selectedMapTrain?.speed === 0);

    const prevStop = stops.length > 0 ? stops[curStopIdx] : null;
    const nextStop =
      stops.length > 1 && !isAtTerminus && curStopIdx < stops.length - 1
        ? stops[curStopIdx + 1]
        : null;

    // Derive exact current km from live map OR full unfiltered schedule match
    const exactPassMatch = curCode ? allSched.find((s) => s.station_code === curCode) : undefined;
    const curKmRaw = isAtTerminus
      ? totalKm
      : typeof selectedMapTrain?.curKm === 'number' && selectedMapTrain.curKm > 0
        ? selectedMapTrain.curKm
        : exactPassMatch
          ? exactPassMatch.distance
          : prevStop
            ? prevStop.distance
            : 0;

    // Always compute distToNext from the SAME station represented by nextName!
    let distToNext: string | null = null;
    if (nextStop && nextStop.distance > curKmRaw) {
      distToNext = (nextStop.distance - curKmRaw).toFixed(1);
    } else if (!nextStop && !isAtTerminus && selectedMapTrain?.nextKm && selectedMapTrain.nextKm > curKmRaw) {
      distToNext = (selectedMapTrain.nextKm - curKmRaw).toFixed(1);
    }

    const prevCode = prevStop?.station_code || curCode;
    const nextCode = isAtTerminus
      ? ''
      : nextStop?.station_code || selectedMapTrain?.nextStn || '';

    const prevName = (prevCode && (stationNames[prevCode] || prevStop?.station_name || prevCode)) || '—';
    const nextName = isAtTerminus
      ? 'Terminus reached'
      : (nextCode && (stationNames[nextCode] || nextStop?.station_name || nextCode)) || '—';

    const atStation =
      isAtTerminus ||
      liveStatus?.departedCurStn === false ||
      (!liveStatus && Boolean(selectedMapTrain && !selectedMapTrain.departed && selectedMapTrain.speed === 0));

    const progressPct =
      totalKm > 0 ? Math.max(0, Math.min(100, (curKmRaw / totalKm) * 100)) : 0;

    const prevDelay = prevStop?.delay_in_departure ?? prevStop?.delay_in_arrival ?? null;

    return {
      originCode: liveStatus?.source_station || facts?.from?.code || route?.fromCode || '',
      destCode: liveStatus?.destination_station || facts?.to?.code || route?.toCode || '',
      prevCode,
      prevName,
      prevTime:
        prevStop?.actual_departure_time ||
        prevStop?.actual_arrival_time ||
        prevStop?.sch_departure_time ||
        prevStop?.sch_arrival_time ||
        '',
      prevDelay: typeof prevDelay === 'number' ? prevDelay : null,
      prevPf: prevStop?.platform || prevStop?.platform_info?.[0]?.platform_number || '',
      nextCode,
      nextName,
      nextTime:
        nextStop?.actual_arrival_time ||
        nextStop?.sch_arrival_time ||
        nextStop?.actual_departure_time ||
        nextStop?.sch_departure_time ||
        '',
      nextTimeIsEst: Boolean(!nextStop?.actual_arrival_time && nextStop?.sch_arrival_time),
      nextPf: nextStop?.platform || nextStop?.platform_info?.[0]?.platform_number || '',
      curKm: Math.round(curKmRaw),
      totalKm: Math.round(totalKm),
      distToNext,
      progressPct,
      atStation,
      isAtTerminus,
    };
  }, [liveStatus, facts, route, selectedMapTrain, stationNames]);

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

  const is3DView = cameraMode !== 'map' && Boolean(selectedTrainLive);
  const rawDelay =
    typeof liveStatus?.delay === 'number'
      ? liveStatus.delay
      : typeof selectedMapTrain?.delayMins === 'number'
        ? selectedMapTrain.delayMins
        : null;
  const delayBadge = formatDelayStatus(rawDelay, liveStatus?.running_status);

  const visibleTrainCount = useMemo(
    () => trains.filter((t) => activeCategories.has(t.category) && (!onlyLiveGps || t.isLive)).length,
    [trains, activeCategories, onlyLiveGps],
  );
  const visibleLiveGpsCount = useMemo(
    () => trains.filter((t) => activeCategories.has(t.category) && t.isLive).length,
    [trains, activeCategories],
  );
  const metaInfo = TRAIN_CATEGORY_META[selectedCategory];

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#05122b]">
      <RealMapEngine
        trains={trains}
        trainsFetchedAt={trainsFetchedAt}
        activeCategories={activeCategories}
        onlyLiveGps={onlyLiveGps}
        selectedTrainNo={selectedTrainNo}
        selectedTrainLive={selectedTrainLive}
        selectedRoute={route}
        cameraMode={cameraMode}
        mapStyle={mapStyle}
        showRadarOverlay={showRadarOverlay}
        showBuildings3D={showBuildings3D}
        hasSelectedTrain={Boolean(selectedTrainNo)}
        fxConfig={fxConfig}
        resetSignal={resetSignal}
        onPickTrain={(t) =>
          selectTrain(t.trainNo, is3DView ? '3d' : 'map', {
            dayOffset: t.dayOffset,
            keepCamera: is3DView,
          })
        }
      />

      {/* TOP FLOATING COMMAND BAR (Error banner flows cleanly underneath so it never blocks controls!) */}
      <header className="pointer-events-none absolute top-0 left-0 right-0 z-30 p-3 sm:p-4 pt-safe flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto flex items-center gap-2 max-w-full">
            <button
              onClick={() => clearSelection(true)}
              aria-label="Reset to India Live Radar"
              className="glass-pill h-10 px-3 rounded-2xl flex items-center gap-2 hover:border-sky-400/50 transition cursor-pointer shrink-0"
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
              className="glass-pill h-10 px-3.5 rounded-2xl flex items-center gap-2 text-xs sm:text-sm text-slate-300 hover:text-white hover:border-sky-400/60 transition cursor-pointer min-w-[160px] sm:min-w-[260px]"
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
                ({visibleLiveGpsCount.toLocaleString('en-IN')} GPS)
              </span>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 flex-wrap">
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
              aria-label="Toggle 3D buildings"
              className={`glass-pill h-9 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition cursor-pointer ${
                showBuildings3D ? 'text-sky-300 border-sky-400/50' : 'text-slate-400'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">3D</span>
            </button>

            <button
              onClick={() => setOnlyLiveGps((v) => !v)}
              aria-label="Toggle GPS live trains only"
              className={`glass-pill h-9 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition cursor-pointer ${
                onlyLiveGps ? 'text-emerald-300 border-emerald-400/50 bg-emerald-500/15' : 'text-slate-300'
              }`}
            >
              <Globe2 className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">GPS</span>
            </button>

            {is3DView && (
              <>
                <button
                  onClick={() => setFxOpen((v) => !v)}
                  aria-label="3D Graphics FX settings"
                  aria-expanded={fxOpen}
                  className={`glass-pill h-9 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition cursor-pointer ${
                    fxOpen ? 'text-amber-300 border-amber-400/55 bg-amber-500/15' : 'text-sky-200 hover:text-white'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">FX</span>
                </button>
                <button
                  onClick={() => setShowRadarOverlay((v) => !v)}
                  aria-label="Toggle 360° radar overlay"
                  className={`glass-pill h-9 w-9 rounded-full flex items-center justify-center transition cursor-pointer ${
                    showRadarOverlay ? 'text-sky-300 border-sky-400/50 bg-sky-500/15' : 'text-slate-300'
                  }`}
                >
                  <Radar className="h-4 w-4" />
                </button>
                <button
                  onClick={() => trainAudio.playHorn()}
                  aria-label="Play train horn"
                  className="glass-pill h-9 w-9 rounded-full flex items-center justify-center text-amber-300 hover:border-amber-400/50 transition cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                </button>
                <button
                  onClick={handleShare}
                  aria-label="Copy share link"
                  className="glass-pill h-9 w-9 rounded-full flex items-center justify-center text-slate-200 hover:text-white transition cursor-pointer"
                >
                  {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Share2 className="h-4 w-4" />}
                </button>
              </>
            )}

            <button
              onClick={() => loadLiveNetwork(true)}
              aria-label="Refresh live train feed"
              className="glass-pill h-9 w-9 rounded-full flex items-center justify-center text-slate-200 hover:text-white transition cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${feedLoading ? 'animate-spin text-sky-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Compact 3D Graphics FX Control Popover (all 12 live shaders!) */}
        {is3DView && fxOpen && (
          <div
            role="dialog"
            aria-label="3D Engine FX settings"
            className="pointer-events-auto self-end w-full max-w-[320px] max-h-[calc(100dvh-310px)] overflow-y-auto thin-scroll glass-panel rounded-2xl p-3 text-[11px] space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                <span>3D Engine FX ({resolveMood(fxConfig.mood).toUpperCase()})</span>
              </div>
              <button
                onClick={() => setFxOpen(false)}
                aria-label="Close FX menu"
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1 bg-slate-950/60 p-0.5 rounded-xl border border-white/10">
              {(['auto', 'day', 'golden', 'storm', 'night'] as FxMood[]).map((m) => (
                <button
                  key={m}
                  aria-pressed={fxConfig.mood === m}
                  onClick={() =>
                    setFxConfig((prev) => ({
                      ...prev,
                      mood: m,
                      rain: m === 'storm' ? true : resolveMood(m) === 'day' ? false : prev.rain,
                    }))
                  }
                  className={`flex-1 py-1 rounded-lg capitalize font-semibold cursor-pointer transition ${
                    fxConfig.mood === m ? 'bg-sky-500 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['instancing', 'Track Instancing'],
                  ['pbr', 'PBR Materials'],
                  ['normalAlphaShadow', 'Normal + Shadow'],
                  ['ibl', 'HDR IBL Sky'],
                  ['rain', 'Rain Shader'],
                  ['planarReflections', 'Reflections'],
                  ['gpuParticles', 'GPU Particles'],
                  ['emissive', 'Emissive Lamps'],
                  ['hdrBloom', 'HDR Bloom'],
                  ['volumetricLight', 'Volumetric Beam'],
                  ['motionBlur', 'Motion Blur'],
                  ['colorGrading', 'Color Grading'],
                ] as [keyof FxConfig, string][]
              ).map(([key, label]) => {
                const on = Boolean(fxConfig[key]);
                return (
                  <button
                    key={key}
                    aria-pressed={on}
                    onClick={() => setFxConfig((prev) => ({ ...prev, [key]: !on }))}
                    className={`px-2 py-1 rounded-lg text-left border font-medium truncate cursor-pointer transition ${
                      on
                        ? 'bg-sky-500/20 border-sky-400/45 text-sky-100'
                        : 'bg-white/5 border-white/10 text-slate-400'
                    }`}
                  >
                    {on ? '● ' : '○ '}
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1 border-t border-white/10">
              <span className="text-slate-400">Quality</span>
              <div className="flex gap-1">
                {(['auto', 'high', 'lite'] as const).map((q) => (
                  <button
                    key={q}
                    aria-pressed={fxConfig.quality === q}
                    onClick={() => setFxConfig((prev) => ({ ...prev, quality: q }))}
                    className={`px-2 py-0.5 rounded-md capitalize border cursor-pointer ${
                      fxConfig.quality === q
                        ? 'bg-amber-500/25 text-amber-200 border-amber-400/40'
                        : 'text-slate-400 border-transparent hover:text-white'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Non-overlapping API error banner flowing cleanly below header rows */}
        {feedError && (
          <div className="pointer-events-auto mx-auto max-w-md w-full glass-panel rounded-2xl p-3 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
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
        )}
      </header>

      {/* BOTTOM FLOATING COCKPIT + MOBILE QUICK CHIPS + REQUIRED ATTRIBUTION */}
      <footer className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 p-2.5 sm:p-4 pb-safe flex flex-col items-center gap-1.5">
        {/* Mobile quick chips stacked neatly in footer flow (zero overlap!) */}
        {!selectedTrainNo && (
          <div className="pointer-events-auto flex sm:hidden items-center gap-1.5 self-start ml-0.5">
            <button
              onClick={() => {
                setSearchTab('pnr');
                setSearchOpen(true);
              }}
              className="glass-pill rounded-full px-3 py-1.5 text-[11px] font-semibold text-sky-200"
            >
              Check PNR
            </button>
            <button
              onClick={() => {
                setSearchTab('route');
                setSearchOpen(true);
              }}
              className="glass-pill rounded-full px-3 py-1.5 text-[11px] font-semibold text-slate-200"
            >
              Find Route
            </button>
            <button
              onClick={() => {
                setSearchTab('station');
                setSearchOpen(true);
              }}
              className="glass-pill rounded-full px-3 py-1.5 text-[11px] font-semibold text-slate-200"
            >
              Station
            </button>
          </div>
        )}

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
                <span className="text-xs sm:text-sm font-bold text-white truncate max-w-[155px] sm:max-w-[290px]">
                  {selectedTrainName || (detailLoading ? 'Loading…' : `Train ${selectedTrainNo}`)}
                </span>
                {selectedMapTrain?.isLive && (
                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                    GPS Live
                  </span>
                )}
                <span className={`text-[10px] font-semibold shrink-0 ${delayBadge.colorClass}`}>
                  {delayBadge.text}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setDetailOpen(true)}
                  className="glass-pill h-8 px-2.5 rounded-xl flex items-center gap-1 text-[11px] font-semibold text-white hover:border-sky-400/50 transition cursor-pointer"
                >
                  <List className="h-3.5 w-3.5 text-sky-400" />
                  <span>Stops</span>
                </button>
                {!is3DView && selectedTrainLive && (
                  <button
                    onClick={() => {
                      setCameraMode('chase');
                      setMapStyle((prev) => (prev === 'radar' ? 'satellite' : prev));
                    }}
                    className="bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 h-8 px-3 rounded-xl flex items-center gap-1 text-[11px] font-bold text-white shadow-lg shadow-sky-500/30 transition cursor-pointer"
                  >
                    <Box className="h-3.5 w-3.5" />
                    <span>3D</span>
                  </button>
                )}
                <button
                  onClick={() => clearSelection(false)}
                  aria-label="Close selected train"
                  className="h-8 w-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Row 2: Live Journey Progress Bar */}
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

            {/* Row 3: PREV | LIVE SPEED | NEXT */}
            <button
              onClick={() => setDetailOpen(true)}
              className="w-full text-left grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-2.5 py-2 rounded-2xl bg-slate-950/55 border border-white/10 hover:border-sky-400/35 transition cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  {journeyInfo.isAtTerminus
                    ? 'Arrived'
                    : journeyInfo.atStation
                      ? 'At Station'
                      : 'Prev'}
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {journeyInfo.prevName}
                </div>
                <div className="font-mono-num text-[10px] text-slate-300 flex items-center gap-1 truncate">
                  {journeyInfo.prevTime && <span>{journeyInfo.prevTime}</span>}
                  {journeyInfo.prevDelay !== null && journeyInfo.prevDelay > 0 && (
                    <span className="text-amber-300">+{journeyInfo.prevDelay}m</span>
                  )}
                  {journeyInfo.prevPf && (
                    <span className="text-slate-400">· PF {journeyInfo.prevPf}</span>
                  )}
                </div>
              </div>

              <div className="shrink-0 px-2.5 py-1 rounded-xl bg-sky-500/15 border border-sky-400/30 text-center">
                <div className="font-mono-num text-sm sm:text-base font-extrabold text-sky-300 leading-none">
                  {selectedMapTrain ? selectedMapTrain.speed : '—'}
                </div>
                <div className="text-[9px] font-semibold text-slate-300 mt-0.5">
                  km/h
                </div>
              </div>

              <div className="min-w-0 text-right">
                <div className="text-[9px] font-bold uppercase tracking-wider text-sky-300">
                  {journeyInfo.isAtTerminus
                    ? 'Status'
                    : `Next${journeyInfo.distToNext ? ` · ${journeyInfo.distToNext} km` : ''}`}
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {journeyInfo.nextName}
                </div>
                <div className="font-mono-num text-[10px] text-slate-300 flex items-center justify-end gap-1 truncate">
                  {journeyInfo.nextTime && (
                    <span
                      className={
                        journeyInfo.nextTimeIsEst
                          ? 'text-slate-300'
                          : 'text-emerald-300 font-semibold'
                      }
                    >
                      {journeyInfo.nextTimeIsEst ? 'Sch ' : 'ETA '}
                      {journeyInfo.nextTime}
                    </span>
                  )}
                  {journeyInfo.nextPf && (
                    <span className="px-1 rounded bg-white/10 text-amber-200 font-bold">
                      PF {journeyInfo.nextPf}
                    </span>
                  )}
                </div>
              </div>
            </button>

            {detailErr && (
              <div className="text-[11px] text-rose-300 text-center">{detailErr}</div>
            )}

            {/* Row 4: 7 Camera Angle Pills with subtle right scroll fade */}
            {selectedTrainLive && (
              <div className="relative pt-1 border-t border-white/10">
                <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar pr-4">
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
                <div className="pointer-events-none sm:hidden absolute right-0 top-1 bottom-0 w-6 bg-gradient-to-l from-[#0b142a]/90 to-transparent" />
              </div>
            )}
          </div>
        )}

        {/* Category Filter Legend (shown only when no train card is open) */}
        {!selectedTrainNo && (
          <div className="relative max-w-full pointer-events-auto">
            <div className="glass-pill rounded-full px-2 py-1 pr-6 sm:pr-2 flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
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
            <div className="pointer-events-none sm:hidden absolute right-1 top-1 bottom-1 w-6 rounded-r-full bg-gradient-to-l from-[#0b142a]/90 to-transparent" />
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
        onSelectTrain={(no, mode, opts) => selectTrain(no, mode, opts)}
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
        onSelectTrain={(no, mode, opts) => selectTrain(no, mode, opts)}
      />
    </div>
  );
}

export default App;
