import { useEffect, useRef, useState } from 'react';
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
  isAbortError,
  LokoApiError,
  searchStationsLive,
  searchTrainsLive,
} from '../services/lokoApi';

type SearchTab = 'train' | 'route' | 'pnr' | 'station';

interface SearchModalProps {
  open: boolean;
  initialTab?: SearchTab;
  onClose: () => void;
  onSelectTrain: (
    trainNo: string,
    mode: '3d' | 'map',
    opts?: { hintName?: string; startDate?: string },
  ) => void;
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

/** Convert DD-MM-YYYY (from PNR response) -> YYYY-MM-DD (for Loko live/status) */
function normalizeDoj(doj?: string): string | undefined {
  if (!doj) return undefined;
  const m = doj.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(doj)) return doj;
  return undefined;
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
  const [trainResults, setTrainResults] = useState<TrainSearchItem[] | null>(null);
  const [trainLoading, setTrainLoading] = useState(false);
  const [trainErr, setTrainErr] = useState<unknown>(null);

  // Station board search
  const [stnQ, setStnQ] = useState('');
  const [stnResults, setStnResults] = useState<StationSearchItem[] | null>(null);
  const [stnLoading, setStnLoading] = useState(false);
  const [stnErr, setStnErr] = useState<unknown>(null);

  // Between stations search (separate suggestion lists prevent cross-field pollution!)
  const [fromQ, setFromQ] = useState('');
  const [toQ, setToQ] = useState('');
  const [fromCode, setFromCode] = useState('');
  const [toCode, setToCode] = useState('');
  const [focusEnd, setFocusEnd] = useState<'from' | 'to' | null>(null);
  const [fromSuggestions, setFromSuggestions] = useState<StationSearchItem[]>([]);
  const [toSuggestions, setToSuggestions] = useState<StationSearchItem[]>([]);
  const [routeResults, setRouteResults] = useState<RouteSearchTrain[] | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeErr, setRouteErr] = useState<unknown>(null);

  // PNR search
  const [pnrInput, setPnrInput] = useState('');
  const [pnrData, setPnrData] = useState<PNRDetails | null>(null);
  const [pnrLoading, setPnrLoading] = useState(false);
  const [pnrErr, setPnrErr] = useState<unknown>(null);

  const routeAbortRef = useRef<AbortController | null>(null);
  const pnrAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  // Escape key closes modal cleanly
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (focusEnd) setFocusEnd(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, focusEnd, onClose]);

  // Abort in-flight submits on unmount / close
  useEffect(() => {
    if (!open) {
      routeAbortRef.current?.abort();
      pnrAbortRef.current?.abort();
      setFocusEnd(null);
    }
  }, [open]);

  // Debounced live train search with AbortController
  useEffect(() => {
    if (!open || tab !== 'train') return;
    const q = trainQ.trim();
    if (q.length < 2) {
      setTrainResults(null);
      setTrainLoading(false);
      setTrainErr(null);
      return;
    }
    const ctrl = new AbortController();
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setTrainLoading(true);
      setTrainErr(null);
      try {
        const res = await searchTrainsLive(q, ctrl.signal);
        if (!cancelled) setTrainResults(res);
      } catch (e) {
        if (!cancelled && !isAbortError(e)) setTrainErr(e);
      } finally {
        if (!cancelled) setTrainLoading(false);
      }
    }, 340);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [trainQ, open, tab]);

  // Debounced live station search with AbortController
  useEffect(() => {
    if (!open || tab !== 'station') return;
    const q = stnQ.trim();
    if (q.length < 2) {
      setStnResults(null);
      setStnLoading(false);
      setStnErr(null);
      return;
    }
    const ctrl = new AbortController();
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setStnLoading(true);
      setStnErr(null);
      try {
        const res = await searchStationsLive(q, ctrl.signal);
        if (!cancelled) setStnResults(res);
      } catch (e) {
        if (!cancelled && !isAbortError(e)) setStnErr(e);
      } finally {
        if (!cancelled) setStnLoading(false);
      }
    }, 340);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [stnQ, open, tab]);

  // Debounced From/To autocomplete (isolated state lists!)
  useEffect(() => {
    if (!open || tab !== 'route' || !focusEnd) return;
    const target = focusEnd;
    const raw = (target === 'from' ? fromQ : toQ).replace(/\([^)]*\)/g, '').trim();
    if (raw.length < 2) {
      if (target === 'from') setFromSuggestions([]);
      else setToSuggestions([]);
      return;
    }
    const ctrl = new AbortController();
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchStationsLive(raw, ctrl.signal);
        if (cancelled) return;
        if (target === 'from') setFromSuggestions(res);
        else setToSuggestions(res);
      } catch {
        if (!cancelled) {
          if (target === 'from') setFromSuggestions([]);
          else setToSuggestions([]);
        }
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [fromQ, toQ, focusEnd, open, tab]);

  if (!open) return null;

  const resolveEndpointCode = async (
    explicitCode: string,
    queryText: string,
    signal: AbortSignal,
  ): Promise<string> => {
    if (explicitCode) return explicitCode.toUpperCase();
    const cleaned = queryText.trim();
    if (/^[A-Za-z]{2,5}$/.test(cleaned)) return cleaned.toUpperCase();
    const found = await searchStationsLive(cleaned, signal);
    return found[0]?.code?.toUpperCase() ?? '';
  };

  const handleFindRoute = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setFocusEnd(null);
    setRouteErr(null);
    setRouteResults(null);
    routeAbortRef.current?.abort();
    const ctrl = new AbortController();
    routeAbortRef.current = ctrl;

    if (!fromQ.trim() || !toQ.trim()) {
      setRouteErr(new Error('Please enter both From and To stations.'));
      return;
    }
    setRouteLoading(true);
    try {
      const [f, t] = await Promise.all([
        resolveEndpointCode(fromCode, fromQ, ctrl.signal),
        resolveEndpointCode(toCode, toQ, ctrl.signal),
      ]);
      if (!f || !t) {
        throw new Error('Could not resolve station codes — pick stations from the dropdown.');
      }
      setFromCode(f);
      setToCode(t);
      const res = await fetchTrainsBetweenLive(f, t, undefined, ctrl.signal);
      if (!ctrl.signal.aborted) setRouteResults(res);
    } catch (err) {
      if (!isAbortError(err)) setRouteErr(err);
    } finally {
      if (!ctrl.signal.aborted) setRouteLoading(false);
    }
  };

  const handleCheckPnr = async (e: React.FormEvent) => {
    e.preventDefault();
    setPnrErr(null);
    setPnrData(null);
    pnrAbortRef.current?.abort();
    const ctrl = new AbortController();
    pnrAbortRef.current = ctrl;
    setPnrLoading(true);
    try {
      const res = await fetchPNRStatusLive(pnrInput, ctrl.signal);
      if (!ctrl.signal.aborted) setPnrData(res);
    } catch (err) {
      if (!isAbortError(err)) setPnrErr(err);
    } finally {
      if (!ctrl.signal.aborted) setPnrLoading(false);
    }
  };

  const activeSuggestions = focusEnd === 'from' ? fromSuggestions : toSuggestions;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-6 pt-safe pb-safe">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/65 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full max-w-xl glass-panel rounded-3xl overflow-hidden flex flex-col max-h-[88dvh] border border-sky-400/20 mt-2 sm:mt-8">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrainFront className="h-4 w-4 text-sky-400" />
            <span className="text-sm font-bold text-white">Live Indian Railways Search</span>
          </div>
          <button
            onClick={onClose}
            aria-label="Close search"
            className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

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
                  onClick={() => {
                    setTab(id);
                    setFocusEnd(null);
                  }}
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

              {trainQ.trim().length < 2 && (
                <div className="text-xs text-slate-400 space-y-2">
                  <div>Search all 9,383+ real Indian Railways trains live. Quick picks:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { no: '22436', name: 'NDLS–BSB Vande Bharat Express' },
                      { no: '12951', name: 'Mumbai Tejas Rajdhani' },
                      { no: '12301', name: 'Howrah Rajdhani Express' },
                      { no: '11265', name: 'Jabalpur–Ambikapur Express' },
                      { no: '12841', name: 'Coromandel Express' },
                      { no: '12002', name: 'Bhopal Shatabdi Express' },
                    ].map((x) => (
                      <button
                        key={x.no}
                        onClick={() => {
                          onSelectTrain(x.no, '3d', { hintName: x.name });
                          onClose();
                        }}
                        className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-sky-500/20 border border-white/10 text-slate-200 hover:text-sky-200 text-[11px] font-medium transition cursor-pointer"
                      >
                        {x.no} · {x.name.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {trainResults && trainResults.length === 0 && !trainLoading && trainErr == null && (
                <div className="py-6 text-center text-xs text-slate-400">
                  No trains found for &ldquo;{trainQ.trim()}&rdquo;.
                </div>
              )}

              {trainResults && trainResults.length > 0 && (
                <div className="space-y-1.5">
                  {trainResults.map((t) => (
                    <button
                      key={t.number}
                      onClick={() => {
                        onSelectTrain(t.number, '3d', { hintName: t.name });
                        onClose();
                      }}
                      className="w-full text-left rounded-xl p-3 bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.06] hover:border-sky-400/40 flex items-center justify-between gap-3 transition cursor-pointer"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-mono-num text-xs font-bold text-sky-300 shrink-0">
                          {t.number}
                        </span>
                        <span className="text-sm font-semibold text-white truncate">
                          {t.name}
                        </span>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-sky-400 flex items-center gap-1">
                        <Box className="h-3.5 w-3.5" /> 3D
                      </span>
                    </button>
                  ))}
                </div>
              )}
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
                    onBlur={() => window.setTimeout(() => setFocusEnd((f) => (f === 'from' ? null : f)), 180)}
                    onChange={(e) => {
                      setFromQ(e.target.value);
                      setFromCode('');
                      setFocusEnd('from');
                    }}
                    placeholder="From station (e.g. NDLS)"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-400 outline-none"
                  />
                  {focusEnd === 'from' && activeSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 glass-panel rounded-xl p-1 max-h-44 overflow-y-auto thin-scroll">
                      {activeSuggestions.map((s) => (
                        <button
                          key={s.code}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setFromCode(s.code);
                            setFromQ(`${s.name} (${s.code})`);
                            setFromSuggestions([]);
                            setFocusEnd(null);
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
                  aria-label="Swap stations"
                  onClick={() => {
                    setFromCode(toCode);
                    setToCode(fromCode);
                    setFromQ(toQ);
                    setToQ(fromQ);
                    setFocusEnd(null);
                    setFromSuggestions([]);
                    setToSuggestions([]);
                    setRouteResults(null);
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
                    onBlur={() => window.setTimeout(() => setFocusEnd((f) => (f === 'to' ? null : f)), 180)}
                    onChange={(e) => {
                      setToQ(e.target.value);
                      setToCode('');
                      setFocusEnd('to');
                    }}
                    placeholder="To station (e.g. HWH)"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-400 outline-none"
                  />
                  {focusEnd === 'to' && activeSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 glass-panel rounded-xl p-1 max-h-44 overflow-y-auto thin-scroll">
                      {activeSuggestions.map((s) => (
                        <button
                          key={s.code}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setToCode(s.code);
                            setToQ(`${s.name} (${s.code})`);
                            setToSuggestions([]);
                            setFocusEnd(null);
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
                <span>Find Real Trains (Today IST)</span>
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
                          onSelectTrain(r.number, r.runs_today === false ? 'map' : '3d', {
                            hintName: r.name,
                          });
                          onClose();
                        }}
                        className="w-full text-left rounded-xl p-3 bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.07] hover:border-sky-400/40 flex items-center justify-between gap-2 transition cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono-num text-xs font-bold text-sky-300">
                              {r.number}
                            </span>
                            <span className="text-sm font-semibold text-white truncate">
                              {r.name}
                            </span>
                            {r.runs_today === false && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">
                                Not today
                              </span>
                            )}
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
                        <span className="shrink-0 text-xs font-semibold text-sky-400">
                          {r.runs_today === false ? 'Route' : 'Track'}
                        </span>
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
                    value={pnrInput}
                    onChange={(e) => setPnrInput(e.target.value.replace(/\D/g, ''))}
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
                      const statusUpper = (p.current_status ?? '').toUpperCase();
                      const cnf = statusUpper.startsWith('CNF') || statusUpper.includes('CONFIRM');
                      const seatStr = p.coach
                        ? p.berth
                          ? `${p.coach}/${p.berth}`
                          : p.coach
                        : '';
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
                                {seatStr ? ` · ${seatStr}` : ''}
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
                      onSelectTrain(pnrData.train_number, '3d', {
                        hintName: pnrData.train_name,
                        startDate: normalizeDoj(pnrData.doj),
                      });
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

              {stnResults && stnResults.length === 0 && !stnLoading && stnErr == null && (
                <div className="py-6 text-center text-xs text-slate-400">
                  No stations found for &ldquo;{stnQ.trim()}&rdquo;.
                </div>
              )}

              {stnResults && stnResults.length > 0 && (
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
              )}
            </>
          )}
        </div>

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
