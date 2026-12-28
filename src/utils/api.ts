import type { DataSource, LiveTrainSnapshot, PNRResult, TrainDef } from '../types/railway';
import { getTrain, SAMPLE_PNRS, TRAINS } from '../data/trains';
import { computeLiveSnapshot, formatMinutesAsTime, getISTParts } from './telemetry';

/**
 * Fetch live train telemetry via our free Cloudflare Pages Function (/api/live/:trainNo),
 * gracefully falling back to our real-time IST timetable & corridor estimator if offline
 * or running in local Vite dev mode without backend keys.
 */
export async function fetchLiveTrainStatus(
  train: TrainDef,
  options?: { overrideProgress?: number | null },
): Promise<LiveTrainSnapshot> {
  if (typeof options?.overrideProgress === 'number') {
    return computeLiveSnapshot(train, {
      overrideProgress: options.overrideProgress,
      source: 'ESTIMATED',
      sourceNote: 'Previewing journey timeline',
    });
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(`/api/live/${encodeURIComponent(train.number)}`, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);

    if (res.ok) {
      const ct = res.headers.get('content-type') ?? '';
      if (ct.includes('application/json')) {
        const data = (await res.json()) as {
          source?: DataSource;
          sourceNote?: string;
          delayMin?: number;
          progress?: number;
        };
        if (typeof data.delayMin === 'number' || typeof data.progress === 'number') {
          return computeLiveSnapshot(train, {
            overrideDelayMin: data.delayMin,
            overrideProgress: data.progress,
            source: data.source ?? 'LIVE',
            sourceNote: data.sourceNote ?? 'Live upstream telemetry',
          });
        }
      }
    }
  } catch {
    // Graceful silent fallback to IST schedule estimation
  }

  return computeLiveSnapshot(train, {
    source: 'ESTIMATED',
    sourceNote: 'Live IST timetable sync · Add free API key in Cloudflare for GPS feed',
  });
}

function deterministicPNRHash(pnr: string): number {
  let h = 5381;
  for (let i = 0; i < pnr.length; i++) {
    h = (h * 33) ^ pnr.charCodeAt(i);
  }
  return Math.abs(h);
}

/**
 * Lookup 10-digit PNR via Cloudflare Pages Function (/api/pnr/:pnr).
 * Falls back cleanly to a realistic DEMO ticket linked to a real train so
 * users can always experience the full PNR -> 3D Live Track flow for free!
 */
export async function fetchPNRStatus(rawPnr: string): Promise<PNRResult> {
  const pnr = rawPnr.replace(/\D/g, '').slice(0, 10);
  if (pnr.length !== 10) {
    throw new Error('Please enter a valid 10-digit PNR number.');
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(`/api/pnr/${encodeURIComponent(pnr)}`, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (res.ok && (res.headers.get('content-type') ?? '').includes('application/json')) {
      const data = (await res.json()) as PNRResult;
      if (data && data.pnr && data.trainNumber) {
        return data;
      }
    }
  } catch {
    // Fall back to deterministic demo mode
  }

  // Match sample PNRs to iconic real trains
  const sampleMap: Record<string, string> = {
    [SAMPLE_PNRS[0].pnr]: '22436',
    [SAMPLE_PNRS[1].pnr]: '12951',
    [SAMPLE_PNRS[2].pnr]: '11265',
    [SAMPLE_PNRS[3].pnr]: '12002',
  };

  const hash = deterministicPNRHash(pnr);
  const train =
    (sampleMap[pnr] ? getTrain(sampleMap[pnr]) : undefined) ??
    TRAINS[hash % TRAINS.length];

  const fromStop = train.stops[0];
  const toStop = train.stops[train.stops.length - 1];
  const ist = getISTParts();
  const isChairCar = train.category === 'vande_bharat' || train.category === 'shatabdi';
  const coachPool = isChairCar ? ['C3', 'C5', 'C7', 'E1'] : ['B2', 'B4', 'A1', 'S3'];
  const berthTypes = isChairCar ? ['Window', 'Aisle', 'Middle'] : ['LB', 'MB', 'UB', 'SL', 'SU'];
  const travelClass = isChairCar ? (hash % 3 === 0 ? 'EC' : 'CC') : ['2A', '3A', 'SL'][hash % 3];
  const coach = coachPool[hash % coachPool.length];
  const seatBase = 12 + (hash % 40);
  const isRacSample = pnr === SAMPLE_PNRS[2].pnr;

  return {
    pnr,
    source: 'DEMO',
    sourceNote:
      'Demo PNR preview (no paid API key required). Connect a free RailRadar/IndianRail API key in Cloudflare env for live IRCTC PNR lookups.',
    trainNumber: train.number,
    trainName: train.name,
    doj: ist.dateKey,
    fromCode: fromStop.code,
    fromName: fromStop.name,
    toCode: toStop.code,
    toName: toStop.name,
    departureTime: formatMinutesAsTime(fromStop.depMin ?? 360),
    arrivalTime: formatMinutesAsTime(toStop.arrMin ?? 900),
    travelClass,
    quota: 'GN',
    chartStatus: hash % 2 === 0 ? 'Chart Prepared' : 'Chart Not Prepared',
    platform: fromStop.pf,
    fare: isChairCar ? 1565 : travelClass === '2A' ? 2480 : travelClass === '3A' ? 1745 : 640,
    passengers: [
      {
        number: 1,
        bookingStatus: isRacSample ? 'WL/14' : `CNF/${coach}/${seatBase}`,
        currentStatus: isRacSample ? `RAC/4/${coach}` : 'CNF',
        coach,
        berth: String(seatBase),
        berthType: berthTypes[hash % berthTypes.length],
        prediction: isRacSample ? '92% chance of confirm' : undefined,
      },
      {
        number: 2,
        bookingStatus: isRacSample ? 'WL/15' : `CNF/${coach}/${seatBase + 1}`,
        currentStatus: 'CNF',
        coach,
        berth: String(seatBase + 1),
        berthType: berthTypes[(hash + 1) % berthTypes.length],
      },
    ],
  };
}
