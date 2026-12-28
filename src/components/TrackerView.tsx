import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Eye,
  List,
  Map as MapIcon,
  Moon,
  Navigation2,
  Pause,
  Play,
  Radar,
  Rotate3d,
  Share2,
  Square,
  Sun,
  Sunrise,
  Sunset,
  Volume2,
  VolumeX,
  Wind,
  Check,
  Bell,
} from 'lucide-react';
import {
  CATEGORY_META,
  type AtmosphereMode,
  type CameraMode,
  type LiveTrainSnapshot,
  type TrainDef,
} from '../types/railway';
import { computeLiveSnapshot } from '../utils/telemetry';
import { fetchLiveTrainStatus } from '../utils/api';
import { trainAudio } from '../utils/audio';
import { TrainScene3D } from './TrainScene3D';
import { IndiaRadarMap } from './IndiaRadarMap';
import { ScheduleDrawer } from './ScheduleDrawer';

interface TrackerViewProps {
  train: TrainDef;
  initialMode?: '3d' | 'map';
  onSelectTrain: (train: TrainDef) => void;
  onBackHome: () => void;
}

const CAMERA_MODES: { id: CameraMode; label: string; icon: typeof Navigation2 }[] = [
  { id: 'chase', label: 'Chase', icon: Navigation2 },
  { id: 'front', label: 'Front', icon: Camera },
  { id: 'window', label: 'Window', icon: Square },
  { id: 'side', label: 'Side', icon: Eye },
  { id: 'orbit', label: 'Orbit', icon: Rotate3d },
  { id: 'aerial', label: 'Aerial', icon: Wind },
  { id: 'map', label: 'Map', icon: MapIcon },
];

const SIM_SPEEDS = [1, 5, 20, 60];
const ATMO_CYCLE: AtmosphereMode[] = ['auto', 'day', 'dusk', 'night', 'dawn'];

export function TrackerView({
  train,
  initialMode = '3d',
  onSelectTrain,
  onBackHome,
}: TrackerViewProps) {
  const [cameraMode, setCameraMode] = useState<CameraMode>(
    initialMode === 'map' ? 'map' : 'chase',
  );
  const [atmosphere, setAtmosphere] = useState<AtmosphereMode>('auto');
  const [showRadar, setShowRadar] = useState(true);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [speedMultIdx, setSpeedMultIdx] = useState(0);
  const [manualProgress, setManualProgress] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [showOrbitHint, setShowOrbitHint] = useState(true);

  const [snapshot, setSnapshot] = useState<LiveTrainSnapshot>(() =>
    computeLiveSnapshot(train),
  );

  const lastCamera3D = useRef<CameraMode>('chase');
  const progressRef = useRef<number>(snapshot.progress);

  // Sync live upstream telemetry once when train changes
  useEffect(() => {
    setManualProgress(null);
    const initial = computeLiveSnapshot(train);
    setSnapshot(initial);
    progressRef.current = initial.progress;

    let cancelled = false;
    fetchLiveTrainStatus(train).then((live) => {
      if (!cancelled) {
        setSnapshot(live);
        progressRef.current = live.progress;
      }
    });

    return () => {
      cancelled = true;
    };
  }, [train]);

  // Auto-fade orbit drag hint after 5.5s
  useEffect(() => {
    const t = window.setTimeout(() => setShowOrbitHint(false), 5500);
    return () => window.clearTimeout(t);
  }, []);

  // Tick real-time telemetry (live IST or accelerated sim preview!)
  useEffect(() => {
    if (!playing) {
      trainAudio.setSpeed(0);
      return;
    }
    const mult = SIM_SPEEDS[speedMultIdx];
    const id = window.setInterval(() => {
      if (manualProgress !== null || mult > 1) {
        // Advance smoothly along route
        const totalMin = Math.max(10, snapshot.totalDurationMin);
        const deltaMin = (0.5 / 60) * mult;
        const nextProg = (progressRef.current + deltaMin / totalMin) % 1;
        progressRef.current = nextProg;
        setManualProgress(nextProg);
        const snap = computeLiveSnapshot(train, {
          overrideProgress: nextProg,
          source: 'ESTIMATED',
          sourceNote: mult > 1 ? `Fast-forwarding journey at ${mult}x` : 'Previewing timeline position',
        });
        setSnapshot(snap);
        trainAudio.setSpeed(snap.speedKmh);
      } else {
        const snap = computeLiveSnapshot(train);
        progressRef.current = snap.progress;
        setSnapshot(snap);
        trainAudio.setSpeed(snap.speedKmh);
      }
    }, 500);

    return () => window.clearInterval(id);
  }, [playing, speedMultIdx, manualProgress, train, snapshot.totalDurationMin]);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      trainAudio.stop();
    };
  }, []);

  const handleSelectCamera = (mode: CameraMode) => {
    if (mode !== 'map') lastCamera3D.current = mode;
    setCameraMode(mode);
  };

  const handleScrub = (val: number) => {
    const p = Math.max(0, Math.min(1, val));
    progressRef.current = p;
    setManualProgress(p);
    setSnapshot(
      computeLiveSnapshot(train, {
        overrideProgress: p,
        source: 'ESTIMATED',
        sourceNote: 'Scrubbing journey timeline',
      }),
    );
  };

  const handleJumpLive = () => {
    setManualProgress(null);
    setSpeedMultIdx(0);
    setPlaying(true);
    const live = computeLiveSnapshot(train);
    progressRef.current = live.progress;
    setSnapshot(live);
  };

  const handleJumpToStop = useCallback(
    (stopIndex: number) => {
      const stop = train.stops[stopIndex];
      const totalDist = Math.max(1, train.stops[train.stops.length - 1].distKm);
      const p = stop.distKm / totalDist;
      handleScrub(Math.min(0.995, p));
      setScheduleOpen(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [train],
  );

  const handleToggleSound = () => {
    const enabled = trainAudio.toggle();
    setSoundOn(enabled);
    if (enabled) trainAudio.setSpeed(playing ? snapshot.speedKmh : 0);
  };

  const handleCycleAtmo = () => {
    const idx = ATMO_CYCLE.indexOf(atmosphere);
    setAtmosphere(ATMO_CYCLE[(idx + 1) % ATMO_CYCLE.length]);
  };

  const handleShare = async () => {
    const url = `${window.location.origin}${window.location.pathname}?train=${train.number}&mode=${cameraMode === 'map' ? 'map' : '3d'}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const meta = CATEGORY_META[train.category];
  const AtmoIcon =
    atmosphere === 'day'
      ? Sun
      : atmosphere === 'dawn'
        ? Sunrise
        : atmosphere === 'dusk'
          ? Sunset
          : Moon;

  const stopDots = useMemo(() => {
    const total = Math.max(1, train.stops[train.stops.length - 1].distKm);
    return train.stops.map((s) => ({ code: s.code, pct: (s.distKm / total) * 100 }));
  }, [train]);

  const isMapMode = cameraMode === 'map';

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#070d1a]">
      {/* FULL-SCREEN VIEWPORT: 3D WORLD OR INDIA LIVE RADAR MAP */}
      {isMapMode ? (
        <IndiaRadarMap
          selectedTrain={train}
          onSelectTrain={(t) => onSelectTrain(t)}
          onEnter3D={(t) => {
            onSelectTrain(t);
            setCameraMode(lastCamera3D.current);
          }}
          onClose={() => setCameraMode(lastCamera3D.current)}
        />
      ) : (
        <>
          <TrainScene3D
            train={train}
            snapshot={snapshot}
            cameraMode={cameraMode}
            atmosphere={atmosphere}
            showRadarOverlay={showRadar}
          />

          {/* Top Floating HUD Bar */}
          <div className="pointer-events-none absolute top-0 left-0 right-0 z-20 p-3 sm:p-4 pt-safe flex items-start justify-between gap-2">
            {/* Left: Back + Train Pill */}
            <div className="pointer-events-auto flex items-center gap-2 min-w-0">
              <button
                onClick={onBackHome}
                className="glass-pill h-10 w-10 rounded-full flex items-center justify-center text-slate-200 hover:text-white hover:border-sky-400/50 transition cursor-pointer shrink-0"
                title="Search another train / PNR"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>

              <div className="glass-pill rounded-2xl px-3 py-1.5 sm:px-3.5 sm:py-2 min-w-0 max-w-[60vw] sm:max-w-md">
                <div className="flex items-center gap-2">
                  <span
                    className="font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded shrink-0"
                    style={{ background: meta.badgeBg, color: meta.badgeText }}
                  >
                    {train.number}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-white truncate">
                    {train.shortName}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-300 mt-0.5 truncate">
                  <span className="relative flex h-1.5 w-1.5 shrink-0">
                    <span className="animate-radar-pulse absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-400" />
                  </span>
                  <span className={snapshot.delayMin === 0 ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                    {snapshot.delayLabel}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="truncate">
                    {train.stops[0].code} → {train.stops[train.stops.length - 1].code}
                  </span>
                  <span className="hidden sm:inline text-slate-500">·</span>
                  <span className="hidden sm:inline uppercase text-[9px] font-bold tracking-wider text-sky-300">
                    {manualProgress !== null ? 'PREVIEW' : snapshot.source}
                  </span>
                </div>
              </div>
            </div>

            {/* Right: Quick Action Controls */}
            <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => setShowRadar((r) => !r)}
                className={`glass-pill h-9 w-9 sm:w-auto sm:px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-medium transition cursor-pointer ${
                  showRadar ? 'text-sky-300 border-sky-400/50 bg-sky-500/15' : 'text-slate-300'
                }`}
                title="Toggle Tesla-style 360° Radar Overlay"
              >
                <Radar className="h-4 w-4" />
                <span className="hidden md:inline">360°</span>
              </button>

              <button
                onClick={handleCycleAtmo}
                className="glass-pill h-9 w-9 sm:w-auto sm:px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-medium text-slate-200 hover:text-white transition cursor-pointer"
                title={`Time of day: ${atmosphere}`}
              >
                <AtmoIcon className="h-4 w-4 text-amber-300" />
                <span className="hidden md:inline capitalize">{atmosphere}</span>
              </button>

              <button
                onClick={() => trainAudio.playHorn()}
                className="glass-pill h-9 w-9 rounded-full hidden sm:flex items-center justify-center text-amber-300 hover:text-amber-200 hover:border-amber-400/50 transition cursor-pointer"
                title="Sound Indian Railways Horn!"
              >
                <Bell className="h-4 w-4" />
              </button>

              <button
                onClick={handleToggleSound}
                className={`glass-pill h-9 w-9 rounded-full flex items-center justify-center transition cursor-pointer ${
                  soundOn ? 'text-sky-300 border-sky-400/50' : 'text-slate-300'
                }`}
                title={soundOn ? 'Mute Train Audio' : 'Enable Live Train Audio FX'}
              >
                {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              <button
                onClick={handleShare}
                className="glass-pill h-9 w-9 rounded-full hidden sm:flex items-center justify-center text-slate-200 hover:text-white transition cursor-pointer"
                title="Copy share link"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Share2 className="h-4 w-4" />}
              </button>

              <button
                onClick={() => setScheduleOpen(true)}
                className="glass-pill h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-semibold text-white hover:border-sky-400/50 transition cursor-pointer"
                title="View Route Schedule & Coach Position"
              >
                <List className="h-4 w-4 text-sky-400" />
                <span className="hidden sm:inline">Route</span>
              </button>
            </div>
          </div>

          {/* Subtle 360° Gesture Hint */}
          {showOrbitHint && (
            <div className="pointer-events-none fixed top-20 left-1/2 z-10 glass-pill rounded-full px-3.5 py-1 text-[11px] text-sky-200/90 flex items-center gap-1.5 whitespace-nowrap animate-fade">
              <Rotate3d className="h-3.5 w-3.5 text-sky-400" />
              <span>Drag to look 360° · Scroll or pinch to zoom</span>
            </div>
          )}

          {/* BOTTOM FLOATING GLASS DOCK (Directly inspired by Screenshot 1!) */}
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 p-3 sm:p-4 pb-safe flex justify-center">
            <div className="pointer-events-auto glass-panel rounded-3xl px-3.5 py-3 sm:px-5 sm:py-3.5 w-full max-w-2xl space-y-2.5">
              {/* Progress Scrubber with Station Dots */}
              <div className="relative flex items-center gap-2">
                <div className="relative flex-1 flex items-center">
                  {/* Station tick markers */}
                  <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-1">
                    {stopDots.map((d) => (
                      <span
                        key={d.code}
                        style={{ left: `${d.pct}%` }}
                        className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-1.5 w-1.5 rounded-full bg-white/50"
                      />
                    ))}
                  </div>
                  {/* Active filled bar */}
                  <div
                    className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-gradient-to-r from-sky-500 to-cyan-300"
                    style={{ width: `${snapshot.progress * 100}%` }}
                  />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.001}
                    value={snapshot.progress}
                    onChange={(e) => handleScrub(parseFloat(e.target.value))}
                    className="timeline-scrubber relative z-10 w-full"
                    aria-label="Journey timeline scrubber"
                  />
                </div>
                {(manualProgress !== null || speedMultIdx > 0) && (
                  <button
                    onClick={handleJumpLive}
                    className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 hover:bg-emerald-500/30 transition cursor-pointer"
                  >
                    Live
                  </button>
                )}
              </div>

              {/* Main Telemetry Row */}
              <div className="flex items-center justify-between gap-3">
                {/* Speed + IST Clock */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className="shrink-0 pr-3 border-r border-white/15">
                    <div className="font-mono-num text-base sm:text-xl font-bold text-white leading-none">
                      ≈{snapshot.speedKmh}
                      <span className="text-[10px] sm:text-xs font-medium text-sky-300 ml-1">
                        km/h
                      </span>
                    </div>
                    <div className="font-mono-num text-[10px] sm:text-[11px] text-slate-400 mt-1">
                      {snapshot.istClock} IST
                    </div>
                  </div>

                  {/* Current / Next Station */}
                  <button
                    onClick={() => setScheduleOpen(true)}
                    className="text-left min-w-0 hover:opacity-90 transition cursor-pointer"
                  >
                    <div className="text-xs sm:text-sm font-bold text-white truncate">
                      {snapshot.atStation ? snapshot.prevStop.name : snapshot.nextStop.name}
                    </div>
                    <div className="text-[10px] sm:text-[11px] text-slate-300 mt-0.5 flex items-center gap-1.5 font-mono-num truncate">
                      <span className="font-sans text-sky-300 font-medium">
                        {snapshot.atStation ? 'At station' : 'Next'}
                      </span>
                      <span>·</span>
                      <span>{snapshot.nextEtaLive}</span>
                      <span>·</span>
                      <span>PF {snapshot.nextStop.pf}</span>
                      <span className="hidden sm:inline text-slate-500">·</span>
                      <span className="hidden sm:inline text-slate-400">
                        {snapshot.distToNextKm.toFixed(1)} km
                      </span>
                    </div>
                  </button>
                </div>

                {/* Play/Pause & Speed Multiplier */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => setPlaying((p) => !p)}
                    className="h-9 w-9 rounded-full bg-sky-500 hover:bg-sky-400 text-white flex items-center justify-center shadow-lg shadow-sky-500/35 transition cursor-pointer"
                    title={playing ? 'Pause' : 'Play'}
                  >
                    {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
                  </button>
                  <button
                    onClick={() => setSpeedMultIdx((i) => (i + 1) % SIM_SPEEDS.length)}
                    className="font-mono-num h-9 min-w-[38px] px-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white transition cursor-pointer"
                    title="Simulation speed multiplier"
                  >
                    {SIM_SPEEDS[speedMultIdx]}x
                  </button>
                </div>
              </div>

              {/* Camera Mode Pills (Scrollable cleanly on mobile!) */}
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-1 border-t border-white/10">
                {CAMERA_MODES.map(({ id, label, icon: Icon }) => {
                  const active = cameraMode === id;
                  return (
                    <button
                      key={id}
                      onClick={() => handleSelectCamera(id)}
                      className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap transition cursor-pointer shrink-0 ${
                        active
                          ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50 shadow-[0_0_12px_rgba(56,189,248,0.25)]'
                          : 'text-slate-300 hover:text-white hover:bg-white/10 border border-transparent'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Schedule & Coach Position Drawer */}
          <ScheduleDrawer
            open={scheduleOpen}
            snapshot={snapshot}
            onClose={() => setScheduleOpen(false)}
            onJumpToStop={handleJumpToStop}
          />
        </>
      )}
    </div>
  );
}
