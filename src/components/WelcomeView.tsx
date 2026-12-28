import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Box,
  Compass,
  Loader2,
  Map as MapIcon,
  Search,
  Sparkles,
  Ticket,
  TrainFront,
  AlertCircle,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import {
  CATEGORY_META,
  type BetweenTrainResult,
  type PNRResult,
  type Station,
  type TrainDef,
} from '../types/railway';
import { searchStations } from '../data/stations';
import { findTrainsBetween, getTrain, SAMPLE_PNRS, searchTrains, TRAINS } from '../data/trains';
import { fetchPNRStatus } from '../utils/api';
import { computeLiveSnapshot, formatDuration, formatMinutesAsTime, getISTParts } from '../utils/telemetry';
import { TrainScene3D } from './TrainScene3D';

interface WelcomeViewProps {
  onTrackTrain: (train: TrainDef, mode?: '3d' | 'map') => void;
  onOpenRadar: () => void;
}

type SearchTab = 'number' | 'between' | 'pnr';

export function WelcomeView({ onTrackTrain, onOpenRadar }: WelcomeViewProps) {
  const [tab, setTab] = useState<SearchTab>('number');

  // Train number / name search state
  const [trainQuery, setTrainQuery] = useState('');

  // Between stations state
  const [fromQuery, setFromQuery] = useState('New Delhi (NDLS)');
  const [toQuery, setToQuery] = useState('Varanasi Jn (BSB)');
  const [fromCode, setFromCode] = useState('NDLS');
  const [toCode, setToCode] = useState('BSB');
  const [focusField, setFocusField] = useState<'from' | 'to' | null>(null);
  const [betweenResults, setBetweenResults] = useState<BetweenTrainResult[] | null>(null);

  // PNR state
  const [pnrInput, setPnrInput] = useState('');
  const [pnrLoading, setPnrLoading] = useState(false);
  const [pnrError, setPnrError] = useState<string | null>(null);
  const [pnrResult, setPnrResult] = useState<PNRResult | null>(null);

  const heroTrain = useMemo(() => getTrain('22436') ?? TRAINS[0], []);
  const ist = useMemo(() => getISTParts(), []);

  const trainMatches = useMemo(() => searchTrains(trainQuery, 6), [trainQuery]);
  const stationSuggestions = useMemo(() => {
    if (focusField === 'from') return searchStations(fromQuery.replace(/\([^)]*\)/g, ''), 6);
    if (focusField === 'to') return searchStations(toQuery.replace(/\([^)]*\)/g, ''), 6);
    return [];
  }, [focusField, fromQuery, toQuery]);

  const handleSelectStation = (field: 'from' | 'to', s: Station) => {
    if (field === 'from') {
      setFromCode(s.code);
      setFromQuery(`${s.name} (${s.code})`);
    } else {
      setToCode(s.code);
      setToQuery(`${s.name} (${s.code})`);
    }
    setFocusField(null);
    setBetweenResults(null);
  };

  const handleSwapStations = () => {
    setFromCode(toCode);
    setToCode(fromCode);
    setFromQuery(toQuery);
    setToQuery(fromQuery);
    setBetweenResults(null);
  };

  const handleSearchBetween = (e?: React.FormEvent) => {
    e?.preventDefault();
    setFocusField(null);
    setBetweenResults(findTrainsBetween(fromCode, toCode));
  };

  const handlePnrLookup = async (overridePnr?: string) => {
    const clean = (overridePnr ?? pnrInput).replace(/\D/g, '').slice(0, 10);
    setPnrInput(clean);
    setPnrError(null);
    if (clean.length !== 10) {
      setPnrError('Enter a valid 10-digit PNR number.');
      return;
    }
    setPnrLoading(true);
    try {
      const res = await fetchPNRStatus(clean);
      setPnrResult(res);
    } catch (err) {
      setPnrError(err instanceof Error ? err.message : 'Unable to fetch PNR status.');
    } finally {
      setPnrLoading(false);
    }
  };

  const quickTrains = ['22436', '12951', '11265', '12002', '12301', '20901']
    .map((no) => getTrain(no))
    .filter((t): t is TrainDef => Boolean(t));

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#070d1a]">
      {/* Live 3D Animated Background Hero */}
      <div className="absolute inset-0 z-0">
        <TrainScene3D
          train={heroTrain}
          cameraMode="side"
          atmosphere="dusk"
          showRadarOverlay={true}
          isHero={true}
        />
        {/* Subtle dark radial vignette for crisp UI readability */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, rgba(7,13,26,0.34) 0%, rgba(7,13,26,0.72) 68%, rgba(4,8,18,0.9) 100%)',
          }}
        />
      </div>

      {/* Main Responsive Overlay Content */}
      <div className="relative z-10 h-full w-full overflow-y-auto thin-scroll flex flex-col">
        {/* Top Navbar */}
        <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-safe pt-4 pb-2 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 flex items-center justify-center shadow-lg shadow-sky-500/30">
              <TrainFront className="h-5 w-5 text-white" />
            </div>
            <div>
              <span className="text-lg font-extrabold tracking-tight text-white">
                See<span className="text-sky-400">My</span>Train
              </span>
              <div className="hidden sm:block text-[10px] font-medium tracking-wider uppercase text-sky-300/80 -mt-0.5">
                360° 3D Live Indian Railways
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex glass-pill rounded-full px-3 py-1.5 items-center gap-2 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="animate-radar-pulse absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
              </span>
              <span className="font-mono-num text-slate-200">{ist.clockStr} IST</span>
              <span className="text-slate-500">·</span>
              <span className="text-emerald-300 font-medium">{TRAINS.length} Active</span>
            </div>

            <button
              onClick={onOpenRadar}
              className="glass-pill hover:border-sky-400/60 text-white text-xs sm:text-sm font-semibold px-3.5 py-2 rounded-full flex items-center gap-1.5 transition cursor-pointer"
            >
              <MapIcon className="h-3.5 w-3.5 text-sky-400" />
              <span>Live Map</span>
            </button>
          </div>
        </header>

        {/* Center Hero + Command Deck */}
        <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 flex flex-col justify-center py-6 sm:py-10">
          <div className="text-center mb-6 sm:mb-7">
            <div className="inline-flex items-center gap-1.5 glass-pill rounded-full px-3 py-1 text-[11px] font-semibold text-sky-300 mb-3">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Real-time 360° 3D · 100% Free · Phone & Laptop</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.1] drop-shadow-lg">
              See your train move{' '}
              <span className="bg-gradient-to-r from-sky-300 via-blue-400 to-cyan-300 bg-clip-text text-transparent">
                live in 3D
              </span>
            </h1>
            <p className="mt-2.5 text-sm sm:text-base text-slate-300 max-w-xl mx-auto">
              Track any Indian Railways train by number, between stations, or PNR — with Tesla-style 360° surroundings, cab POV, and live India radar.
            </p>
          </div>

          {/* Search Command Panel */}
          <div className="glass-panel rounded-3xl p-3.5 sm:p-5 w-full">
            {/* Tabs */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-950/60 border border-white/10 mb-4">
              {(
                [
                  { id: 'number', label: 'Train No.', icon: Search },
                  { id: 'between', label: 'Stations', icon: ArrowLeftRight },
                  { id: 'pnr', label: 'PNR Status', icon: Ticket },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setTab(id);
                      setFocusField(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-lg shadow-sky-500/25'
                        : 'text-slate-300 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: TRAIN NUMBER / NAME */}
            {tab === 'number' && (
              <div>
                <div className="glass-input rounded-2xl flex items-center gap-2.5 px-3.5 py-3">
                  <Search className="h-4 w-4 text-sky-400 shrink-0" />
                  <input
                    type="text"
                    value={trainQuery}
                    onChange={(e) => setTrainQuery(e.target.value)}
                    placeholder="Search train number or name (e.g. 22436, Rajdhani, 11265)"
                    className="w-full bg-transparent text-sm text-white placeholder-slate-400 outline-none"
                  />
                  {trainQuery && (
                    <button
                      onClick={() => setTrainQuery('')}
                      className="text-xs text-slate-400 hover:text-white px-2 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="mt-3 max-h-60 overflow-y-auto thin-scroll space-y-1.5">
                  {trainMatches.length === 0 ? (
                    <div className="py-6 text-center text-sm text-slate-400">
                      No trains matched &ldquo;{trainQuery}&rdquo;. Try 22436, 12951, 12002, or 11265.
                    </div>
                  ) : (
                    trainMatches.map((t) => {
                      const snap = computeLiveSnapshot(t);
                      const meta = CATEGORY_META[t.category];
                      return (
                        <button
                          key={t.number}
                          onClick={() => onTrackTrain(t, '3d')}
                          className="w-full text-left rounded-2xl p-3 bg-white/[0.03] hover:bg-sky-500/12 border border-white/[0.06] hover:border-sky-400/40 flex items-center justify-between gap-3 transition group cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md"
                                style={{ background: meta.badgeBg, color: meta.badgeText }}
                              >
                                {t.number}
                              </span>
                              <span className="text-sm font-semibold text-white truncate">
                                {t.shortName}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-slate-400 flex items-center gap-2 flex-wrap">
                              <span>
                                {t.stops[0].code} → {t.stops[t.stops.length - 1].code}
                              </span>
                              <span>·</span>
                              <span className="font-mono-num text-sky-300">
                                ≈{snap.speedKmh} km/h
                              </span>
                              <span>·</span>
                              <span className={snap.delayMin === 0 ? 'text-emerald-400' : 'text-amber-400'}>
                                {snap.delayLabel}
                              </span>
                            </div>
                          </div>
                          <div className="shrink-0 flex items-center gap-1 text-xs font-semibold text-sky-400 group-hover:translate-x-0.5 transition">
                            <Box className="h-4 w-4" />
                            <span className="hidden sm:inline">3D</span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: BETWEEN STATIONS */}
            {tab === 'between' && (
              <form onSubmit={handleSearchBetween} className="space-y-3">
                <div className="relative grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2.5 items-center">
                  <div className="relative">
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 ml-2 mb-1 block">
                      From Station
                    </label>
                    <input
                      type="text"
                      value={fromQuery}
                      onFocus={() => setFocusField('from')}
                      onChange={(e) => {
                        setFromQuery(e.target.value);
                        setFocusField('from');
                      }}
                      placeholder="Origin station or code"
                      className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-400 outline-none"
                    />
                    {focusField === 'from' && stationSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 z-40 glass-panel rounded-2xl p-1.5 max-h-52 overflow-y-auto thin-scroll">
                        {stationSuggestions.map((s) => (
                          <button
                            key={s.code}
                            type="button"
                            onClick={() => handleSelectStation('from', s)}
                            className="w-full text-left px-3 py-2 rounded-xl hover:bg-sky-500/20 flex items-center justify-between text-xs cursor-pointer"
                          >
                            <span className="font-medium text-white">{s.name}</span>
                            <span className="font-mono-num text-sky-300 font-bold">{s.code}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleSwapStations}
                    className="sm:mt-5 mx-auto h-9 w-9 rounded-full glass-pill flex items-center justify-center text-sky-300 hover:text-white hover:border-sky-400/50 transition cursor-pointer"
                    title="Swap stations"
                  >
                    <ArrowLeftRight className="h-4 w-4" />
                  </button>

                  <div className="relative">
                    <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 ml-2 mb-1 block">
                      To Station
                    </label>
                    <input
                      type="text"
                      value={toQuery}
                      onFocus={() => setFocusField('to')}
                      onChange={(e) => {
                        setToQuery(e.target.value);
                        setFocusField('to');
                      }}
                      placeholder="Destination station or code"
                      className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-400 outline-none"
                    />
                    {focusField === 'to' && stationSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 z-40 glass-panel rounded-2xl p-1.5 max-h-52 overflow-y-auto thin-scroll">
                        {stationSuggestions.map((s) => (
                          <button
                            key={s.code}
                            type="button"
                            onClick={() => handleSelectStation('to', s)}
                            className="w-full text-left px-3 py-2 rounded-xl hover:bg-sky-500/20 flex items-center justify-between text-xs cursor-pointer"
                          >
                            <span className="font-medium text-white">{s.name}</span>
                            <span className="font-mono-num text-sky-300 font-bold">{s.code}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    className="flex-1 bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-semibold text-sm py-3 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-sky-500/25 transition cursor-pointer"
                  >
                    <Search className="h-4 w-4" />
                    <span>Find Trains</span>
                  </button>
                </div>

                {/* Popular route quick chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                  <span className="text-[11px] text-slate-400 shrink-0">Popular:</span>
                  {[
                    { f: 'NDLS', fn: 'New Delhi', t: 'BSB', tn: 'Varanasi Jn' },
                    { f: 'MMCT', fn: 'Mumbai Central', t: 'NDLS', tn: 'New Delhi' },
                    { f: 'NDLS', fn: 'New Delhi', t: 'BPL', tn: 'Bhopal Jn' },
                    { f: 'JBP', fn: 'Jabalpur Jn', t: 'ABKP', tn: 'Ambikapur' },
                    { f: 'MAS', fn: 'MGR Chennai Central', t: 'SBC', tn: 'KSR Bengaluru City' },
                  ].map((r) => (
                    <button
                      key={`${r.f}-${r.t}`}
                      type="button"
                      onClick={() => {
                        setFromCode(r.f);
                        setToCode(r.t);
                        setFromQuery(`${r.fn} (${r.f})`);
                        setToQuery(`${r.tn} (${r.t})`);
                        setBetweenResults(findTrainsBetween(r.f, r.t));
                      }}
                      className="text-[11px] px-2.5 py-1 rounded-full bg-white/5 hover:bg-sky-500/20 text-slate-300 hover:text-sky-200 border border-white/10 whitespace-nowrap transition cursor-pointer"
                    >
                      {r.f} → {r.t}
                    </button>
                  ))}
                </div>

                {betweenResults && (
                  <div className="mt-2 max-h-56 overflow-y-auto thin-scroll space-y-1.5">
                    {betweenResults.length === 0 ? (
                      <div className="py-5 text-center text-xs text-slate-400">
                        No direct trains found in current dataset for {fromCode} → {toCode}. Try one of the popular corridors above!
                      </div>
                    ) : (
                      betweenResults.map((r) => {
                        const meta = CATEGORY_META[r.train.category];
                        return (
                          <button
                            key={r.train.number}
                            type="button"
                            onClick={() => onTrackTrain(r.train, '3d')}
                            className="w-full text-left rounded-2xl p-3 bg-white/[0.04] hover:bg-sky-500/12 border border-white/[0.07] hover:border-sky-400/40 flex items-center justify-between gap-3 transition cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md"
                                  style={{ background: meta.badgeBg, color: meta.badgeText }}
                                >
                                  {r.train.number}
                                </span>
                                <span className="text-sm font-semibold text-white truncate">
                                  {r.train.shortName}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-2 text-xs text-slate-300 font-mono-num">
                                <span>{formatMinutesAsTime(r.fromStop.depMin ?? 0)}</span>
                                <ArrowRight className="h-3 w-3 text-slate-500" />
                                <span>{formatMinutesAsTime(r.toStop.arrMin ?? 0)}</span>
                                <span className="text-slate-500">·</span>
                                <span className="font-sans text-[11px] text-slate-400">
                                  {formatDuration(r.durationMin)} · {r.distanceKm} km
                                </span>
                              </div>
                            </div>
                            <span className="shrink-0 text-xs font-semibold text-sky-400 flex items-center gap-1">
                              <Box className="h-4 w-4" />
                              Track
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </form>
            )}

            {/* TAB 3: PNR STATUS */}
            {tab === 'pnr' && (
              <div className="space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handlePnrLookup();
                  }}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <div className="glass-input rounded-xl flex items-center gap-2.5 px-3.5 py-2.5 flex-1">
                    <Ticket className="h-4 w-4 text-sky-400 shrink-0" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      value={pnrInput}
                      onChange={(e) => setPnrInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="Enter 10-digit PNR number"
                      className="w-full bg-transparent font-mono-num tracking-widest text-sm text-white placeholder-slate-400 placeholder:font-sans placeholder:tracking-normal outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={pnrLoading}
                    className="bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 disabled:opacity-60 text-white font-semibold text-sm px-5 py-2.5 rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    {pnrLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Check PNR'}
                  </button>
                </form>

                {/* Sample PNRs for instant testing */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <span className="text-[11px] text-slate-400 shrink-0">Try sample:</span>
                  {SAMPLE_PNRS.map((s) => (
                    <button
                      key={s.pnr}
                      type="button"
                      onClick={() => handlePnrLookup(s.pnr)}
                      className="text-[11px] font-mono-num px-2.5 py-1 rounded-full bg-white/5 hover:bg-sky-500/20 text-sky-200 border border-white/10 whitespace-nowrap transition cursor-pointer"
                    >
                      {s.pnr}
                    </button>
                  ))}
                </div>

                {pnrError && (
                  <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{pnrError}</span>
                  </div>
                )}

                {pnrResult && (
                  <div className="rounded-2xl bg-slate-950/60 border border-sky-400/25 p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono-num text-xs font-bold text-white">
                            PNR {pnrResult.pnr}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                              pnrResult.source === 'LIVE'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {pnrResult.source}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {pnrResult.chartStatus}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-white mt-0.5">
                          {pnrResult.trainNumber} · {pnrResult.trainName}
                        </div>
                        <div className="text-xs text-slate-300 mt-0.5 flex items-center gap-1.5">
                          <span>{pnrResult.fromCode}</span>
                          <span className="font-mono-num text-sky-300">{pnrResult.departureTime}</span>
                          <ArrowRight className="h-3 w-3 text-slate-500" />
                          <span>{pnrResult.toCode}</span>
                          <span className="font-mono-num text-sky-300">{pnrResult.arrivalTime}</span>
                          <span className="text-slate-500">·</span>
                          <span>Class {pnrResult.travelClass} · PF {pnrResult.platform}</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {pnrResult.passengers.map((p) => {
                        const isCnf = p.currentStatus.startsWith('CNF');
                        return (
                          <div
                            key={p.number}
                            className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 flex items-center justify-between text-xs"
                          >
                            <div className="flex items-center gap-2">
                              {isCnf ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                              ) : (
                                <Clock className="h-4 w-4 text-amber-400 shrink-0" />
                              )}
                              <div>
                                <div className="font-semibold text-white">Passenger {p.number}</div>
                                <div className="text-[11px] text-slate-400">
                                  Coach {p.coach} · Seat {p.berth} ({p.berthType})
                                </div>
                              </div>
                            </div>
                            <span
                              className={`font-mono-num font-bold text-[11px] ${
                                isCnf ? 'text-emerald-400' : 'text-amber-300'
                              }`}
                            >
                              {p.currentStatus}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="text-[11px] text-slate-400 leading-snug">
                      {pnrResult.sourceNote}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const found = getTrain(pnrResult.trainNumber) ?? TRAINS[0];
                        onTrackTrain(found, '3d');
                      }}
                      className="w-full bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-semibold text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-sky-500/25 transition cursor-pointer"
                    >
                      <Box className="h-4 w-4" />
                      <span>Track Your Train in 3D Now</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Quick Featured Action Row */}
            <div className="mt-4 pt-3.5 border-t border-white/10 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span className="text-[11px] text-slate-400 shrink-0">Live:</span>
                {quickTrains.map((t) => (
                  <button
                    key={t.number}
                    onClick={() => onTrackTrain(t, '3d')}
                    className="font-mono-num text-[11px] px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-sky-500/20 border border-white/10 text-slate-200 hover:text-white whitespace-nowrap transition cursor-pointer"
                  >
                    {t.number}
                  </button>
                ))}
              </div>
              <button
                onClick={onOpenRadar}
                className="shrink-0 bg-white/10 hover:bg-white/15 border border-sky-400/35 text-sky-200 hover:text-white font-semibold text-xs px-4 py-2 rounded-full flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5 text-sky-400" />
                <span>Explore Live India Radar</span>
              </button>
            </div>
          </div>
        </main>

        {/* Minimal Footer */}
        <footer className="pb-safe pb-4 px-4 text-center text-[11px] text-slate-400">
          SeeMyTrain · Open-source 3D Indian Railways Tracker · Built for free hosting on Cloudflare Pages
        </footer>
      </div>
    </div>
  );
}
