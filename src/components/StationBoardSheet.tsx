import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Building2, Loader2, RefreshCw, X } from 'lucide-react';
import type { StationBoardResponse } from '../types/railway';
import { fetchStationBoard, isAbortError } from '../services/lokoApi';

interface StationBoardSheetProps {
  stationCode: string | null;
  onClose: () => void;
  onSelectTrain: (
    trainNo: string,
    mode: '3d' | 'map',
    opts?: { hintName?: string; startDate?: string },
  ) => void;
}

function fmtIso(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function StationBoardSheet({
  stationCode,
  onClose,
  onSelectTrain,
}: StationBoardSheetProps) {
  const [data, setData] = useState<StationBoardResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadBoard = useCallback(
    async (code: string, bypassCache = false) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setErr(null);
      try {
        const res = await fetchStationBoard(code, 30, { signal: ctrl.signal, bypassCache });
        if (!ctrl.signal.aborted) setData(res);
      } catch (e) {
        if (!ctrl.signal.aborted && !isAbortError(e)) {
          setErr(e instanceof Error ? e.message : 'Unable to load station board.');
        }
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    // Always clear previous station immediately so stale data NEVER leaks under a new station!
    setData(null);
    setErr(null);
    if (!stationCode) {
      abortRef.current?.abort();
      return;
    }
    loadBoard(stationCode, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [stationCode, loadBoard]);

  useEffect(() => {
    if (!stationCode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stationCode, onClose]);

  if (!stationCode) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end items-end sm:items-stretch">
      <div onClick={onClose} className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" />
      <aside className="relative z-10 w-full sm:w-[430px] max-h-[82dvh] sm:max-h-full glass-panel rounded-t-3xl sm:rounded-none sm:rounded-l-3xl flex flex-col overflow-hidden border-t sm:border-l border-sky-400/20">
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Building2 className="h-5 w-5 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                {data?.station?.name ?? stationCode}
              </div>
              <div className="font-mono-num text-[11px] text-sky-300">
                {stationCode} · Live Arrivals & Departures
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => loadBoard(stationCode, true)}
              aria-label="Refresh station board"
              className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-sky-400' : ''}`} />
            </button>
            <button
              onClick={onClose}
              aria-label="Close station board"
              className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-1.5">
          {loading && !data && (
            <div className="flex items-center justify-center gap-2 text-xs text-slate-400 py-10">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              Loading live station board...
            </div>
          )}

          {err && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-200 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{err}</span>
            </div>
          )}

          {!loading && !err && data && (!data.trains || data.trains.length === 0) && (
            <div className="py-10 text-center text-xs text-slate-400">
              No arrivals or departures scheduled in this window.
            </div>
          )}

          {data?.trains?.map((t, i) => {
            const notice = (t.notice || t.status || '').toLowerCase();
            const isCancelled = notice.includes('cancel');
            const isAbnormal =
              isCancelled || notice.includes('divert') || notice.includes('resched');
            const hasDelay = typeof t.delay_min === 'number';
            const delay = t.delay_min ?? 0;
            const timeLabel = t.arrives_at
              ? `Arr ${fmtIso(t.arrives_at)}`
              : t.departs_at
                ? `Dep ${fmtIso(t.departs_at)}`
                : '—';

            return (
              <button
                key={`${t.train_no}-${t.run_date ?? i}-${i}`}
                onClick={() => {
                  onSelectTrain(t.train_no, isCancelled ? 'map' : '3d', {
                    hintName: t.train_name,
                    startDate: t.run_date,
                  });
                  onClose();
                }}
                className="w-full text-left rounded-xl p-3 bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.06] hover:border-sky-400/40 transition cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-num text-xs font-bold text-sky-300 shrink-0">
                      {t.train_no}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-white truncate">
                      {t.train_name}
                    </span>
                  </div>
                  {t.platform && (
                    <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-slate-200 shrink-0">
                      PF {t.platform}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-400 truncate">
                    {t.from} → {t.to}
                  </span>
                  <div className="flex items-center gap-2 font-mono-num shrink-0">
                    <span className="text-slate-200">{timeLabel}</span>
                    {isCancelled ? (
                      <span className="text-rose-400 font-bold uppercase text-[10px]">
                        Cancelled
                      </span>
                    ) : isAbnormal ? (
                      <span className="text-amber-300 font-bold uppercase text-[10px]">
                        {t.notice || t.status}
                      </span>
                    ) : !hasDelay ? (
                      <span className="text-slate-500">—</span>
                    ) : delay > 0 ? (
                      <span className="text-amber-300 font-semibold">+{delay}m</span>
                    ) : delay < 0 ? (
                      <span className="text-sky-300">{delay}m early</span>
                    ) : (
                      <span className="text-emerald-400">On time</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="px-4 py-2 pb-safe border-t border-white/10 bg-slate-950/50 text-[10px] text-slate-400">
          Train data by{' '}
          <a
            href="https://loko.devh.in"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-300 hover:underline font-semibold"
          >
            Loko
          </a>
        </div>
      </aside>
    </div>
  );
}
