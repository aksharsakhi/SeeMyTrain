import { Clock, MapPin, TrainFront, Utensils, X } from 'lucide-react';
import { CATEGORY_META, type LiveTrainSnapshot } from '../types/railway';
import { formatMinutesAsTime } from '../utils/telemetry';

interface ScheduleDrawerProps {
  open: boolean;
  snapshot: LiveTrainSnapshot;
  onClose: () => void;
  onJumpToStop: (stopIndex: number) => void;
}

function getCoachColor(code: string): string {
  if (code === 'EOG' || code === 'SLR') return 'bg-slate-600/80 border-slate-400/40 text-slate-100';
  if (code === 'PC') return 'bg-amber-600/80 border-amber-400/40 text-amber-50';
  if (code.startsWith('H') || code.startsWith('E')) return 'bg-rose-600/80 border-rose-400/40 text-rose-50';
  if (code.startsWith('A')) return 'bg-blue-600/80 border-blue-400/40 text-blue-50';
  if (code.startsWith('B') || code.startsWith('C')) return 'bg-sky-600/80 border-sky-400/40 text-sky-50';
  if (code.startsWith('S')) return 'bg-emerald-600/80 border-emerald-400/40 text-emerald-50';
  return 'bg-indigo-600/80 border-indigo-400/40 text-indigo-50';
}

export function ScheduleDrawer({
  open,
  snapshot,
  onClose,
  onJumpToStop,
}: ScheduleDrawerProps) {
  if (!open) return null;
  const { train, prevStopIndex, nextStopIndex, delayMin, atStation, source, sourceNote } = snapshot;
  const meta = CATEGORY_META[train.category];

  return (
    <div className="fixed inset-0 z-50 flex justify-end items-end sm:items-stretch">
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
      />

      {/* Drawer / Mobile Bottom Sheet */}
      <aside className="relative w-full sm:w-[410px] max-h-[82vh] sm:max-h-full glass-panel rounded-t-3xl sm:rounded-none sm:rounded-l-3xl flex flex-col overflow-hidden z-10 border-t sm:border-l border-sky-400/20">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md"
                style={{ background: meta.badgeBg, color: meta.badgeText }}
              >
                {train.number}
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {meta.label} · {train.zone}
              </span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase ${
                  source === 'LIVE'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-sky-500/20 text-sky-300'
                }`}
              >
                {source}
              </span>
            </div>
            <h2 className="text-base font-bold text-white mt-1 leading-snug">
              {train.name}
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2">
              <span>Loco: {train.loco}</span>
              <span>·</span>
              <span>Max {train.maxSpeedKmh} km/h</span>
              {train.pantry && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <Utensils className="h-3 w-3" /> Pantry
                  </span>
                </>
              )}
            </p>
          </div>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Coach Composition Strip */}
        <div className="px-4 py-3 border-b border-white/10 bg-slate-950/35">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Coach Position (Tap stop below to jump 3D preview)
          </div>
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1">
            <div className="shrink-0 h-7 px-2 rounded-md bg-gradient-to-r from-red-600 to-rose-700 border border-white/30 flex items-center gap-1 text-[10px] font-bold text-white">
              <TrainFront className="h-3 w-3" />
              {train.loco === 'VB-SET' ? 'DM' : train.loco}
            </div>
            {train.coaches.map((c, i) => (
              <div
                key={`${c}-${i}`}
                className={`shrink-0 h-7 min-w-[30px] px-1.5 rounded-md border flex items-center justify-center font-mono-num text-[10px] font-bold ${getCoachColor(c)}`}
              >
                {c}
              </div>
            ))}
          </div>
        </div>

        {/* Route Timeline Stops */}
        <div className="flex-1 overflow-y-auto thin-scroll px-4 py-3 space-y-1">
          {train.stops.map((stop, idx) => {
            const isPast = idx < prevStopIndex || (idx === prevStopIndex && !atStation);
            const isCurrent = idx === prevStopIndex && atStation;
            const isNext = idx === nextStopIndex && !atStation;
            const schArr = stop.arrMin !== null ? formatMinutesAsTime(stop.arrMin) : 'Origin';
            const schDep = stop.depMin !== null ? formatMinutesAsTime(stop.depMin) : 'Dest';
            const liveArr =
              stop.arrMin !== null ? formatMinutesAsTime(stop.arrMin + delayMin) : 'Origin';

            return (
              <button
                key={stop.code}
                onClick={() => onJumpToStop(idx)}
                className={`w-full text-left flex items-stretch gap-3 p-2.5 rounded-xl transition cursor-pointer ${
                  isCurrent || isNext
                    ? 'bg-sky-500/15 border border-sky-400/35'
                    : 'hover:bg-white/[0.05] border border-transparent'
                }`}
              >
                {/* Vertical Track Line */}
                <div className="flex flex-col items-center w-5 shrink-0">
                  <div
                    className={`w-0.5 flex-1 ${
                      idx === 0 ? 'bg-transparent' : isPast || isCurrent ? 'bg-sky-400' : 'bg-slate-600'
                    }`}
                  />
                  <div
                    className={`h-3.5 w-3.5 rounded-full border-2 flex items-center justify-center ${
                      isCurrent
                        ? 'bg-sky-400 border-white shadow-[0_0_12px_rgba(56,189,248,0.9)]'
                        : isNext
                          ? 'bg-amber-400 border-white shadow-[0_0_10px_rgba(251,191,36,0.75)]'
                          : isPast
                            ? 'bg-sky-500 border-sky-300'
                            : 'bg-slate-900 border-slate-500'
                    }`}
                  />
                  <div
                    className={`w-0.5 flex-1 ${
                      idx === train.stops.length - 1
                        ? 'bg-transparent'
                        : isPast
                          ? 'bg-sky-400'
                          : 'bg-slate-600'
                    }`}
                  />
                </div>

                {/* Stop Info */}
                <div className="flex-1 min-w-0 py-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-semibold text-white truncate">
                        {stop.name}
                      </span>
                      <span className="font-mono-num text-[11px] text-sky-300 shrink-0">
                        {stop.code}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono-num text-slate-400 shrink-0">
                      PF {stop.pf}
                    </span>
                  </div>

                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 font-mono-num text-slate-300">
                      <Clock className="h-3 w-3 text-slate-500" />
                      <span>{stop.arrMin !== null ? liveArr : schDep}</span>
                      {delayMin > 0 && stop.arrMin !== null && (
                        <span className="text-slate-500 line-through">{schArr}</span>
                      )}
                      {stop.arrMin !== null && stop.depMin !== null && (
                        <span className="text-slate-500 font-sans">
                          ({Math.max(1, stop.depMin - stop.arrMin)}m halt)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-slate-400 font-mono-num">
                      <MapPin className="h-3 w-3" />
                      <span>{stop.distKm} km</span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer Note */}
        <div className="px-4 py-2.5 pb-safe border-t border-white/10 bg-slate-950/50 text-[10px] text-slate-400 leading-snug">
          {sourceNote}
        </div>
      </aside>
    </div>
  );
}
