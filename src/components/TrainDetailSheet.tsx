import { useState } from 'react';
import { Activity, Clock, Gauge, Info, MapPin, TrainFront, X } from 'lucide-react';
import {
  TRAIN_CATEGORY_META,
  type CoachCompositionResponse,
  type LiveStatusResponse,
  type TrainClassGroup,
  type TrainFacts,
  type TrainRouteData,
} from '../types/railway';

interface TrainDetailSheetProps {
  open: boolean;
  trainNo: string;
  trainName?: string;
  category: TrainClassGroup;
  liveStatus: LiveStatusResponse | null;
  route: TrainRouteData | null;
  facts: TrainFacts | null;
  coaches: CoachCompositionResponse | null;
  stationNames: Record<string, string>;
  loading: boolean;
  onClose: () => void;
}

function getCoachStyle(kind: string, code: string): string {
  const k = kind.toLowerCase();
  if (k.includes('engine') || code === 'LOCO') return 'bg-rose-600/80 border-rose-300/40 text-white';
  if (k.includes('power') || k.includes('luggage') || k.includes('parcel')) {
    return 'bg-slate-600/80 border-slate-400/40 text-slate-100';
  }
  if (k.includes('pantry') || code === 'PC') return 'bg-amber-600/80 border-amber-300/40 text-amber-50';
  if (code.startsWith('H') || code.startsWith('E')) return 'bg-fuchsia-600/80 border-fuchsia-300/40 text-white';
  if (code.startsWith('A')) return 'bg-blue-600/80 border-blue-300/40 text-white';
  if (code.startsWith('B') || code.startsWith('C')) return 'bg-sky-600/80 border-sky-300/40 text-white';
  if (code.startsWith('S')) return 'bg-emerald-600/80 border-emerald-300/40 text-white';
  return 'bg-indigo-600/75 border-indigo-300/35 text-white';
}

export function TrainDetailSheet({
  open,
  trainNo,
  trainName,
  category,
  liveStatus,
  route,
  facts,
  coaches,
  stationNames,
  loading,
  onClose,
}: TrainDetailSheetProps) {
  const [tab, setTab] = useState<'timeline' | 'coaches' | 'facts'>('timeline');
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);

  if (!open) return null;

  const meta = TRAIN_CATEGORY_META[category];
  const stops = (liveStatus?.days_schedule ?? []).filter((s) => s.stops !== false);
  const routeStops = route?.stops.filter((s) => s.is_stop) ?? [];
  const planKeys = Object.keys(coaches?.plans ?? {});
  const activePlanKey = selectedPlan && coaches?.plans?.[selectedPlan] ? selectedPlan : planKeys[0];

  return (
    <div className="fixed inset-0 z-50 flex justify-end items-end sm:items-stretch">
      <div onClick={onClose} className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" />

      <aside className="relative z-10 w-full sm:w-[430px] max-h-[84vh] sm:max-h-full glass-panel rounded-t-3xl sm:rounded-none sm:rounded-l-3xl flex flex-col overflow-hidden border-t sm:border-l border-sky-400/20">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md"
                style={{ background: meta.badgeBg, color: meta.badgeText }}
              >
                {trainNo}
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {facts?.type ?? liveStatus?.train_type ?? meta.label}
              </span>
              {liveStatus?.running_status && (
                <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                  {liveStatus.running_status.replace('_', ' ')}
                </span>
              )}
            </div>
            <h2 className="text-base font-bold text-white mt-1 leading-snug">
              {facts?.train_name ?? liveStatus?.train_name ?? trainName ?? `Train ${trainNo}`}
            </h2>
            {(liveStatus?.lastUpdated || facts?.distance_km) && (
              <div className="text-[11px] text-slate-400 mt-0.5">
                {facts?.from?.code && facts?.to?.code ? `${facts.from.code} → ${facts.to.code}` : ''}
                {facts?.distance_km ? ` · ${facts.distance_km} km` : ''}
                {liveStatus?.lastUpdated ? ` · Updated ${liveStatus.lastUpdated}` : ''}
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="grid grid-cols-3 gap-1 p-2 border-b border-white/10 bg-slate-950/35">
          {(
            [
              { id: 'timeline', label: 'Live Stops', icon: Activity },
              { id: 'coaches', label: 'Coaches', icon: TrainFront },
              { id: 'facts', label: 'Facts', icon: Info },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`py-1.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold transition cursor-pointer ${
                tab === id
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto thin-scroll p-4">
          {loading && stops.length === 0 && routeStops.length === 0 && (
            <div className="text-center text-xs text-slate-400 py-10">
              Loading real live schedule from Loko...
            </div>
          )}

          {/* TIMELINE TAB */}
          {tab === 'timeline' && (
            <div className="space-y-1">
              {stops.length > 0
                ? stops.map((s, idx) => {
                    const isCur = liveStatus?.curStn === s.station_code;
                    const delay = s.delay_in_arrival ?? s.delay_in_departure ?? 0;
                    const pfHint = s.platform_info?.[0];
                    return (
                      <div
                        key={`${s.station_code}-${idx}`}
                        className={`flex items-stretch gap-3 p-2.5 rounded-xl ${
                          isCur ? 'bg-sky-500/15 border border-sky-400/40' : ''
                        }`}
                      >
                        <div className="flex flex-col items-center w-4 shrink-0">
                          <div
                            className={`w-0.5 flex-1 ${
                              idx === 0 ? 'bg-transparent' : s.departed ? 'bg-sky-400' : 'bg-slate-600'
                            }`}
                          />
                          <div
                            className={`h-3 w-3 rounded-full border-2 ${
                              isCur
                                ? 'bg-sky-400 border-white shadow-[0_0_10px_#38bdf8]'
                                : s.departed
                                  ? 'bg-sky-500 border-sky-300'
                                  : 'bg-slate-900 border-slate-500'
                            }`}
                          />
                          <div
                            className={`w-0.5 flex-1 ${
                              idx === stops.length - 1
                                ? 'bg-transparent'
                                : s.departed
                                  ? 'bg-sky-400'
                                  : 'bg-slate-600'
                            }`}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="truncate">
                              <span className="text-sm font-semibold text-white">
                                {stationNames[s.station_code] ?? s.station_name ?? s.station_code}
                              </span>{' '}
                              <span className="font-mono-num text-[11px] text-sky-300">
                                {s.station_code}
                              </span>
                            </div>
                            <span className="font-mono-num text-[10px] text-slate-300 shrink-0">
                              {s.platform ? `PF ${s.platform}` : pfHint ? `PF ${pfHint.platform_number}` : ''}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-mono-num">
                            <div className="flex items-center gap-2 text-slate-300">
                              <Clock className="h-3 w-3 text-slate-500" />
                              <span>
                                {s.actual_arrival_time || s.actual_departure_time || s.sch_arrival_time || s.sch_departure_time}
                              </span>
                              {delay > 0 && (
                                <span className="text-amber-300 font-semibold">+{delay}m</span>
                              )}
                              {delay === 0 && (
                                <span className="text-emerald-400">On time</span>
                              )}
                            </div>
                            <span className="text-slate-400">
                              {Math.round(s.distance ?? 0)} km
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                : routeStops.map((s) => (
                    <div
                      key={s.code}
                      className="flex items-center justify-between p-2.5 rounded-xl border-b border-white/5"
                    >
                      <div className="min-w-0">
                        <span className="text-sm font-semibold text-white">{s.name}</span>{' '}
                        <span className="font-mono-num text-[11px] text-sky-300">{s.code}</span>
                        <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
                          Day {s.day} · {s.arr_time || 'Origin'} / {s.dep_time || 'Dest'}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono-num text-slate-400 shrink-0">
                        {s.platform ? `PF ${s.platform} · ` : ''}
                        {s.km} km
                      </span>
                    </div>
                  ))}
            </div>
          )}

          {/* COACHES & SEAT MAP TAB */}
          {tab === 'coaches' && (
            <div className="space-y-4">
              {coaches?.coaches && coaches.coaches.length > 0 ? (
                <>
                  <div>
                    <div className="text-[11px] text-slate-400 mb-2">
                      Real front-to-back order ({coaches.basis ?? 'usual'})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {coaches.coaches.map((c) => (
                        <div
                          key={`${c.position}-${c.code}`}
                          className={`h-8 min-w-[38px] px-2 rounded-lg border flex items-center justify-center font-mono-num text-[11px] font-bold ${getCoachStyle(c.kind, c.code)}`}
                          title={c.kind}
                        >
                          {c.code}
                        </div>
                      ))}
                    </div>
                  </div>

                  {planKeys.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-white/10">
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {planKeys.map((k) => (
                          <button
                            key={k}
                            onClick={() => setSelectedPlan(k)}
                            className={`px-3 py-1 rounded-full text-xs font-bold font-mono-num transition cursor-pointer ${
                              activePlanKey === k
                                ? 'bg-sky-500 text-white'
                                : 'bg-white/10 text-slate-300'
                            }`}
                          >
                            {k}
                          </button>
                        ))}
                      </div>
                      {activePlanKey && coaches.plans?.[activePlanKey] && (
                        <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-white">
                              {coaches.plans[activePlanKey].name}
                            </span>
                            <span className="font-mono-num text-sky-300">
                              {coaches.plans[activePlanKey].seats} seats
                            </span>
                          </div>
                          <div className="space-y-2 max-h-60 overflow-y-auto thin-scroll">
                            {coaches.plans[activePlanKey].bays?.slice(0, 6).map((b, bi) => (
                              <div
                                key={bi}
                                className="rounded-xl bg-white/[0.04] p-2 space-y-1"
                              >
                                {b.label && (
                                  <div className="text-[10px] font-semibold text-slate-400">
                                    {b.label}
                                  </div>
                                )}
                                {b.rows?.map((r, ri) => (
                                  <div key={ri} className="flex items-center justify-between gap-2">
                                    <div className="flex gap-1">
                                      {r.left?.map((seat) => (
                                        <span
                                          key={seat.n}
                                          className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/30 font-mono-num text-[10px] text-sky-100"
                                        >
                                          {seat.n} {seat.t}
                                        </span>
                                      ))}
                                    </div>
                                    <div className="flex gap-1">
                                      {r.right?.map((seat) => (
                                        <span
                                          key={seat.n}
                                          className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 font-mono-num text-[10px] text-emerald-100"
                                        >
                                          {seat.n} {seat.t}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-xs text-slate-400 text-center py-8">
                  Coach composition not available for this train right now.
                </div>
              )}
            </div>
          )}

          {/* FACTS TAB */}
          {tab === 'facts' && (
            <div className="space-y-3 text-xs">
              {facts ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl bg-white/[0.05] border border-white/10 p-3">
                      <div className="text-slate-400 flex items-center gap-1">
                        <Gauge className="h-3.5 w-3.5 text-sky-400" /> Avg Speed
                      </div>
                      <div className="font-mono-num text-lg font-bold text-white mt-1">
                        {facts.average_kmh ?? '-'} km/h
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/[0.05] border border-white/10 p-3">
                      <div className="text-slate-400 flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-emerald-400" /> Distance
                      </div>
                      <div className="font-mono-num text-lg font-bold text-white mt-1">
                        {facts.distance_km ?? '-'} km
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/[0.05] border border-white/10 p-3">
                      <div className="text-slate-400">Scheduled Halts</div>
                      <div className="font-mono-num text-lg font-bold text-white mt-1">
                        {facts.halts ?? '-'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/[0.05] border border-white/10 p-3">
                      <div className="text-slate-400">Stations Passed</div>
                      <div className="font-mono-num text-lg font-bold text-white mt-1">
                        {facts.stations_passed ?? '-'}
                      </div>
                    </div>
                  </div>

                  {facts.fastest_section && (
                    <div className="rounded-xl bg-sky-500/10 border border-sky-400/30 p-3">
                      <div className="text-[11px] font-semibold text-sky-300">Fastest Section</div>
                      <div className="text-sm font-bold text-white mt-0.5 font-mono-num">
                        {facts.fastest_section.from} → {facts.fastest_section.to} ·{' '}
                        {facts.fastest_section.kmh} km/h
                      </div>
                      <div className="text-[11px] text-slate-300">
                        {facts.fastest_section.km} km in {facts.fastest_section.min} min
                      </div>
                    </div>
                  )}

                  {facts.longest_nonstop && (
                    <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                      <div className="text-[11px] font-semibold text-slate-400">Longest Non-stop Run</div>
                      <div className="text-sm font-bold text-white mt-0.5 font-mono-num">
                        {facts.longest_nonstop.from} → {facts.longest_nonstop.to} ·{' '}
                        {facts.longest_nonstop.km} km
                      </div>
                    </div>
                  )}

                  {facts.classes && facts.classes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {facts.classes.map((c) => (
                        <span
                          key={c}
                          className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/10 font-mono-num font-bold text-white"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-center text-slate-400 py-8">Loading train facts...</div>
              )}
            </div>
          )}
        </div>

        {/* Required attribution */}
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
