import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Box,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Search,
  Ticket,
  TrainFront,
  X,
} from 'lucide-react';
import type {
  PNRDetails,
  RouteSearchTrain,
  StationSearchItem,
  TrainSearchItem,
} from '../types/railway';
import {
  fetchPNRStatusLive,
  fetchTrainsBetweenLive,
  LokoApiError,
  searchStationsLive,
  searchTrainsLive,
} from '../services/lokoApi';

type SearchTab = 'train' | 'route' | 'pnr' | 'station';

interface SearchModalProps {
  open: boolean;
  initialTab?: SearchTab;
  onClose: () => void;
  onSelectTrain: (trainNo: string, mode: '3d' | 'map', trainName?: string) => void;
  onOpenStationBoard: (stationCode: string) => void;
}

function ErrorBanner({ err }: { err: unknown }) {
  const msg = err instanceof Error ? err.message : 'Something went wrong.';
  const unblock = err instanceof LokoApiError ? err.unblockUrl : undefined;
  return (
    <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-200 space-y-1.5">
      <div className="flex items-start gap-2">
        <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
        <span>{msg}</span>
      </div>
      {unblock && (
        <a
          href={unblock}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-sky-300 underline font-semibold ml-6"
        >
          Open Loko unblock page <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}

export function SearchModal({
  open,
  initialTab = 'train',
  onClose,
  onSelectTrain,
  onOpenStationBoard,
}: SearchModalProps) {
  const [tab, setTab] = useState<SearchTab>(initialTab);

  // Train search
  const [trainQ, setTrainQ] = useState('');
  const [trainResults, setTrainResults] = useState<TrainSearchItem[]>([]);
  const [trainLoading, setTrainLoading] = useState(false);
  const [trainErr, setTrainErr] = useState<unknown>(null);

  // Station board search
  const [stnQ, setStnQ] = useState('');
  const [stnResults, setStnResults] = useState<StationSearchItem[]>([]);
  const [stnLoading, setStnLoading] = useState(false);
  const [stnErr, setStnErr] = useState<unknown>(null);

  // Between stations search
  const [fromQ, setFromQ] = useState('');
  const [toQ, setToQ] = useState('');
  const [fromCode, setFromCode] = useState('');
  const [toCode, setToCode] = useState('');
  const [focusEnd, setFocusEnd] = useState<'from' | 'to' | null>(null);
  const [endSuggestions, setEndSuggestions] = useState<StationSearchItem[]>([]);
  const [routeResults, setRouteResults] = useState<RouteSearchTrain[] | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeErr, setRouteErr] = useState<unknown>(null);

  // PNR search
  const [pnrInput, setPnrInput] = useState('');
  const [pnrData, setPnrData] = useState<PNRDetails | null>(null);
  const [pnrLoading, setPnrLoading] = useState(false);
  const [pnrErr, setPnrErr] = useState<unknown>(null);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  // Debounced live train search across all 9,383+ Indian trains
  useEffect(() => {
    if (!open || tab !== 'train') return;
    if (trainQ.trim().length < 2) {
      setTrainResults([]);
      setTrainErr(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      setTrainLoading(true);
      setTrainErr(null);
      try {
        setTrainResults(await searchTrainsLive(trainQ));
      } catch (e) {
        setTrainErr(e);
      } finally {
        setTrainLoading(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [trainQ, open, tab]);

  // Debounced live station search across all ~9,000 Indian stations
  useEffect(() => {
    if (!open || tab !== 'station') return;
    if (stnQ.trim().length < 2) {
      setStnResults([]);
      setStnErr(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      setStnLoading(true);
      setStnErr(null);
      try {
        setStnResults(await searchStationsLive(stnQ));
      } catch (e) {
        setStnErr(e);
      } finally {
        setStnLoading(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [stnQ, open, tab]);

  // Debounced From/To station autocomplete
  useEffect(() => {
    if (!open || tab !== 'route' || !focusEnd) return;
    const raw = (focusEnd === 'from' ? fromQ : toQ).replace(/\([^)]*\)/g, '').trim();
    if (raw.length < 2) {
      setEndSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        setEndSuggestions(await searchStationsLive(raw));
      } catch {
        setEndSuggestions([]);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [fromQ, toQ, focusEnd, open, tab]);

  if (!open) return null;

  const handleFindRoute = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setFocusEnd(null);
    setRouteErr(null);
    const f = (fromCode || fromQ).trim().toUpperCase();
    const t = (toCode || toQ).trim().toUpperCase();
    if (!f || !t) {
      setRouteErr(new Error('Please select both From and To stations.'));
      return;
    }
    setRouteLoading(true);
    try {
      setRouteResults(await fetchTrainsBetweenLive(f, t));
    } catch (err) {
      setRouteErr(err);
    } finally {
      setRouteLoading(false);
    }
  };

  const handleCheckPnr = async (e: React.FormEvent) => {
    e.preventDefault();
    setPnrErr(null);
    setPnrData(null);
    setPnrLoading(true);
    try {
      setPnrData(await fetchPNRStatusLive(pnrInput));
    } catch (err) {
      setPnrErr(err);
    } finally {
      setPnrLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-6 pt-safe">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/65 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full max-w-xl glass-panel rounded-3xl overflow-hidden flex flex-col max-h-[88vh] border border-sky-400/20 mt-2 sm:mt-8">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrainFront className="h-4 w-4 text-sky-400" />
            <span className="text-sm font-bold text-white">Live Indian Railways Search</span>
          </div>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="p-2 border-b border-white/10 bg-slate-950/40">
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                { id: 'train', label: 'Train', icon: Search },
                { id: 'route', label: 'Route', icon: ArrowLeftRight },
                { id: 'pnr', label: 'PNR', icon: Ticket },
                { id: 'station', label: 'Station', icon: Building2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`py-2 px-1 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-sky-500 text-white shadow-lg shadow-sky-500/25'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto thin-scroll p-4 space-y-3">
          {/* TRAIN SEARCH */}
          {tab === 'train' && (
            <>
              <div className="glass-input rounded-2xl flex items-center gap-2.5 px-3.5 py-2.5">
                <Search className="h-4 w-4 text-sky-400 shrink-0" />
                <input
                  autoFocus
                  type="text"
                  value={trainQ}
                  onChange={(e) => setTrainQ(e.target.value)}
                  placeholder="Any train number or name (e.g. 12951, Vande Bharat, 11265)"
                  className="w-full bg-transparent text-sm text-white placeholder-slate-400 outline-none"
                />
                {trainLoading && <Loader2 className="h-4 w-4 animate-spin text-sky-400 shrink-0" />}
              </div>

              {trainErr != null && <ErrorBanner err={trainErr} />}

              {trainResults.length === 0 && trainQ.trim().length < 2 && (
                <div className="text-xs text-slate-400 space-y-2">
                  <div>Search all 9,383+ real Indian Railways trains live. Quick picks:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { no: '22436', label: '22436 Vande Bharat' },
                      { no: '12951', label: '12951 Mumbai Rajdhani' },
                      { no: '12301', label: '12301 Howrah Rajdhani' },
                      { no: '11265', label: '11265 JBP–ABKP Exp' },
                      { no: '12841', label: '12841 Coromandel Exp' },
                      { no: '12002', label: '12002 Bhopal Shatabdi' },
                    ].map((x) => (
                      <button
                        key={x.no}
                        onClick={() => {
                          onSelectTrain(x.no, '3d', x.label);
                          onClose();
                        }}
                        className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-sky-500/20 border border-white/10 text-slate-200 hover:text-sky-200 text-[11px] font-medium transition cursor-pointer"
                      >
                        {x.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                {trainResults.map((t) => (
                  <button
                    key={t.number}
                    onClick={() => {
                      onSelectTrain(t.number, '3d', t.name);
                      onClose();
                    }}
                    className="w-full text-left rounded-xl p-3 bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.06] hover:border-sky-400/40 flex items-center justify-between gap-3 transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-xs font-bold text-sky-300">
                          {t.number}
                        </span>
                        <span className="text-sm font-semibold text-white truncate">
                          {t.name}
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-sky-400 flex items-center gap-1">
                      <Box className="h-3.5 w-3.5" /> 3D
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          {/* BETWEEN STATIONS */}
          {tab === 'route' && (
            <form onSubmit={handleFindRoute} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2 items-center">
                <div className="relative">
                  <input
                    type="text"
                    value={fromQ}
                    onFocus={() => setFocusEnd('from')}
                    onChange={(e) => {
                      setFromQ(e.target.value);
                      setFromCode('');
                      setFocusEnd('from');
                    }}
                    placeholder="From station (e.g. NDLS)"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-400 outline-none"
                  />
                  {focusEnd === 'from' && endSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 glass-panel rounded-xl p-1 max-h-44 overflow-y-auto thin-scroll">
                      {endSuggestions.map((s) => (
                        <button
                          key={s.code}
                          type="button"
                          onClick={() => {
                            setFromCode(s.code);
                            setFromQ(`${s.name} (${s.code})`);
                            setFocusEnd(null);
                            setEndSuggestions([]);
                          }}
                          className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-sky-500/20 flex items-center justify-between text-xs cursor-pointer"
                        >
                          <span className="text-white truncate">{s.name}</span>
                          <span className="font-mono-num text-sky-300 font-bold ml-2">{s.code}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setFromCode(toCode);
                    setToCode(fromCode);
                    setFromQ(toQ);
                    setToQ(fromQ);
                  }}
                  className="mx-auto h-8 w-8 rounded-full glass-pill flex items-center justify-center text-sky-300 hover:text-white cursor-pointer"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>

                <div className="relative">
                  <input
                    type="text"
                    value={toQ}
                    onFocus={() => setFocusEnd('to')}
                    onChange={(e) => {
                      setToQ(e.target.value);
                      setToCode('');
                      setFocusEnd('to');
                    }}
                    placeholder="To station (e.g. HWH)"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-400 outline-none"
                  />
                  {focusEnd === 'to' && endSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 glass-panel rounded-xl p-1 max-h-44 overflow-y-auto thin-scroll">
                      {endSuggestions.map((s) => (
                        <button
                          key={s.code}
                          type="button"
                          onClick={() => {
                            setToCode(s.code);
                            setToQ(`${s.name} (${s.code})`);
                            setFocusEnd(null);
                            setEndSuggestions([]);
                          }}
                          className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-sky-500/20 flex items-center justify-between text-xs cursor-pointer"
                        >
                          <span className="text-white truncate">{s.name}</span>
                          <span className="font-mono-num text-sky-300 font-bold ml-2">{s.code}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={routeLoading}
                className="w-full bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-white font-semibold text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {routeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                <span>Find Real Trains</span>
              </button>

              {routeErr != null && <ErrorBanner err={routeErr} />}

              {routeResults && (
                <div className="space-y-1.5">
                  {routeResults.length === 0 ? (
                    <div className="text-xs text-slate-400 text-center py-4">
                      No direct trains returned for that pair today.
                    </div>
                  ) : (
                    routeResults.map((r) => (
                      <button
                        key={`${r.number}-${r.from_code}-${r.to_code}`}
                        type="button"
                        onClick={() => {
                          onSelectTrain(r.number, '3d', r.name);
                          onClose();
                        }}
                        className="w-full text-left rounded-xl p-3 bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.07] hover:border-sky-400/40 flex items-center justify-between gap-2 transition cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num text-xs font-bold text-sky-300">
                              {r.number}
                            </span>
                            <span className="text-sm font-semibold text-white truncate">
                              {r.name}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-num text-slate-300">
                            <span>{r.from_code} {r.dep_time}</span>
                            <ArrowRight className="h-3 w-3 text-slate-500" />
                            <span>{r.to_code} {r.arr_time}</span>
                            <span className="text-slate-500">·</span>
                            <span className="font-sans text-slate-400">
                              {r.duration} · {r.distance_km} km
                            </span>
                          </div>
                        </div>
                        <span className="shrink-0 text-xs font-semibold text-sky-400">Track</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </form>
          )}

          {/* REAL LIVE PNR */}
          {tab === 'pnr' && (
            <div className="space-y-3">
              <form onSubmit={handleCheckPnr} className="flex gap-2">
                <div className="glass-input rounded-xl flex items-center gap-2 px-3.5 py-2.5 flex-1">
                  <Ticket className="h-4 w-4 text-sky-400 shrink-0" />
                  <input
                    autoFocus
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={pnrInput}
                    onChange={(e) => setPnrInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="Enter your real 10-digit PNR"
                    className="w-full bg-transparent font-mono-num tracking-widest text-sm text-white placeholder-slate-400 placeholder:font-sans placeholder:tracking-normal outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pnrLoading || pnrInput.length !== 10}
                  className="bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-white font-semibold text-sm px-4 rounded-xl flex items-center justify-center transition cursor-pointer"
                >
                  {pnrLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Check'}
                </button>
              </form>

              <p className="text-[11px] text-slate-400">
                100% live Indian Railways PNR lookup via Loko API — no mock or sample data.
              </p>

              {pnrErr != null && <ErrorBanner err={pnrErr} />}

              {pnrData && (
                <div className="rounded-2xl bg-slate-950/60 border border-sky-400/30 p-3.5 space-y-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono-num text-xs font-bold text-white">
                        PNR {pnrData.pnr}
                      </span>
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                        LIVE
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {pnrData.chart_prepared ? 'Chart Prepared' : 'Chart Not Prepared'}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-white mt-1">
                      {pnrData.train_number} · {pnrData.train_name}
                    </div>
                    <div className="text-xs text-slate-300 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span>{pnrData.boarding_station?.code}</span>
                      <span className="font-mono-num text-sky-300">
                        {pnrData.boarding_station?.departure_time}
                      </span>
                      <ArrowRight className="h-3 w-3 text-slate-500" />
                      <span>{pnrData.destination_station?.code}</span>
                      <span className="text-slate-500">·</span>
                      <span>DOJ {pnrData.doj}</span>
                      {pnrData.class && <span>· {pnrData.class}</span>}
                      {pnrData.boarding_station?.platform && (
                        <span>· PF {pnrData.boarding_station.platform}</span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {pnrData.passengers?.map((p) => {
                      const cnf = (p.current_status ?? '').startsWith('CNF');
                      return (
                        <div
                          key={p.number}
                          className="rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-2">
                            {cnf ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                            ) : (
                              <Clock className="h-4 w-4 text-amber-400 shrink-0" />
                            )}
                            <div>
                              <div className="font-semibold text-white">
                                Passenger {p.number}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                Booked: {p.booking_status ?? '-'}
                                {p.coach ? ` · ${p.coach}/${p.berth ?? ''}` : ''}
                                {p.berth_type ? ` (${p.berth_type})` : ''}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`font-mono-num font-bold ${
                              cnf ? 'text-emerald-400' : 'text-amber-300'
                            }`}
                          >
                            {p.current_status ?? '-'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    onClick={() => {
                      onSelectTrain(pnrData.train_number, '3d', pnrData.train_name);
                      onClose();
                    }}
                    className="w-full bg-sky-500 hover:bg-sky-400 text-white font-semibold text-sm py-2.5 rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <Box className="h-4 w-4" />
                    <span>Track Train Live in 3D</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* LIVE STATION BOARD */}
          {tab === 'station' && (
            <>
              <div className="glass-input rounded-2xl flex items-center gap-2.5 px-3.5 py-2.5">
                <Building2 className="h-4 w-4 text-sky-400 shrink-0" />
                <input
                  autoFocus
                  type="text"
                  value={stnQ}
                  onChange={(e) => setStnQ(e.target.value)}
                  placeholder="Search any Indian station for live board (e.g. NDLS, HWH, CSMT)"
                  className="w-full bg-transparent text-sm text-white placeholder-slate-400 outline-none"
                />
                {stnLoading && <Loader2 className="h-4 w-4 animate-spin text-sky-400 shrink-0" />}
              </div>

              {stnErr != null && <ErrorBanner err={stnErr} />}

              <div className="space-y-1.5">
                {stnResults.map((s) => (
                  <button
                    key={s.code}
                    onClick={() => {
                      onOpenStationBoard(s.code);
                      onClose();
                    }}
                    className="w-full text-left rounded-xl p-3 bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.06] hover:border-sky-400/40 flex items-center justify-between transition cursor-pointer"
                  >
                    <span className="text-sm font-semibold text-white">{s.name}</span>
                    <span className="font-mono-num text-xs font-bold text-sky-300">{s.code}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Attribution inside modal */}
        <div className="px-4 py-2 border-t border-white/10 bg-slate-950/50 text-[10px] text-slate-400 flex items-center justify-between">
          <span>
            Train data by{' '}
            <a
              href="https://loko.devh.in"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-300 hover:underline font-medium"
            >
              Loko
            </a>
          </span>
          <span>Live API · Zero mock data</span>
        </div>
      </div>
    </div>
  );
}
