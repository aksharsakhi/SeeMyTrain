/**
 * Cloudflare Pages Function — 100% Free Serverless API Proxy for SeeMyTrain
 *
 * Routes:
 *   GET /api/health
 *   GET /api/live/:trainNo      -> Attempts free live upstream if keys configured, else returns IST fallback instruction
 *   GET /api/pnr/:pnr           -> Attempts free upstream PNR API if key configured, else returns 204 so client renders demo mode
 *   GET /api/spot?lat=..&lng=.. -> Proxies public keyless lokox.devh.in passing-trains API with CORS + edge cache
 *
 * Optional free environment variables in Cloudflare Pages Dashboard:
 *   RAILRADAR_API_KEY   (free tier at railradar.in)
 *   INDIANRAIL_API_KEY  (free tier at indianrailapi.com)
 */

interface Env {
  RAILRADAR_API_KEY?: string;
  INDIANRAIL_API_KEY?: string;
}

interface EventContext {
  request: Request;
  env: Env;
  params: { path?: string[] };
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Content-Type': 'application/json; charset=utf-8',
};

function json(data: unknown, status = 200, maxAge = 30): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Cache-Control': `public, max-age=${maxAge}`,
    },
  });
}

function getTodayYYYYMMDD(): string {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export async function onRequest(context: EventContext): Promise<Response> {
  const { request, env, params } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const segments = params.path ?? [];
  const route = segments[0] ?? '';

  // GET /api/health
  if (route === 'health') {
    return json({
      ok: true,
      service: 'SeeMyTrain Cloudflare Edge API',
      liveProviders: {
        railRadarConfigured: Boolean(env.RAILRADAR_API_KEY),
        indianRailConfigured: Boolean(env.INDIANRAIL_API_KEY),
        keylessSpotter: 'lokox.devh.in',
      },
      timestamp: new Date().toISOString(),
    });
  }

  // GET /api/live/:trainNo
  if (route === 'live' && segments[1]) {
    const trainNo = segments[1].replace(/\D/g, '').slice(0, 5);
    if (trainNo.length < 4) {
      return json({ error: 'Invalid train number' }, 400);
    }

    // 1. Try RailRadar free API tier if key configured
    if (env.RAILRADAR_API_KEY) {
      try {
        const resp = await fetch(`https://api.railradar.in/v1/trains/${trainNo}/live`, {
          headers: {
            Authorization: `Bearer ${env.RAILRADAR_API_KEY}`,
            Accept: 'application/json',
          },
        });
        if (resp.ok) {
          const payload = (await resp.json()) as Record<string, unknown>;
          const delay =
            typeof payload.delay_minutes === 'number'
              ? payload.delay_minutes
              : typeof payload.delayMin === 'number'
                ? payload.delayMin
                : 0;
          return json({
            source: 'LIVE',
            sourceNote: 'Live telemetry via RailRadar API',
            delayMin: delay,
            raw: payload,
          }, 200, 45);
        }
      } catch {
        // continue to next source
      }
    }

    // 2. Try IndianRailAPI free tier if key configured
    if (env.INDIANRAIL_API_KEY) {
      try {
        const dateStr = getTodayYYYYMMDD();
        const resp = await fetch(
          `https://indianrailapi.com/api/v2/LiveTrainStatus/apikey/${env.INDIANRAIL_API_KEY}/TrainNumber/${trainNo}/Date/${dateStr}`,
          { headers: { Accept: 'application/json' } },
        );
        if (resp.ok) {
          const payload = (await resp.json()) as {
            CurrentStation?: { DelayInArrival?: string };
          };
          const parsedDelay = Number.parseInt(payload?.CurrentStation?.DelayInArrival ?? '0', 10);
          return json({
            source: 'LIVE',
            sourceNote: 'Live status via IndianRailAPI',
            delayMin: Number.isFinite(parsedDelay) ? parsedDelay : 0,
            raw: payload,
          }, 200, 60);
        }
      } catch {
        // fall back cleanly
      }
    }

    // 3. No live key configured — tell client to use IST timetable estimator cleanly
    return json(
      {
        source: 'ESTIMATED',
        sourceNote: 'Synced to IST timetable & corridor (configure free API key for live GPS)',
      },
      200,
      30,
    );
  }

  // GET /api/pnr/:pnr
  if (route === 'pnr' && segments[1]) {
    const pnr = segments[1].replace(/\D/g, '').slice(0, 10);
    if (pnr.length !== 10) {
      return json({ error: 'Invalid 10-digit PNR' }, 400);
    }

    if (env.RAILRADAR_API_KEY) {
      try {
        const resp = await fetch(`https://api.railradar.in/v1/pnr/${pnr}`, {
          headers: {
            Authorization: `Bearer ${env.RAILRADAR_API_KEY}`,
            Accept: 'application/json',
          },
        });
        if (resp.ok) {
          const raw = await resp.json();
          return json({ source: 'LIVE', sourceNote: 'Live PNR via RailRadar API', raw }, 200, 60);
        }
      } catch {
        // fall back to 204
      }
    }

    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // GET /api/spot?lat=..&lng=.. (keyless public passing-trains endpoint proxy)
  if (route === 'spot') {
    const url = new URL(request.url);
    const lat = url.searchParams.get('lat');
    const lng = url.searchParams.get('lng');
    if (!lat || !lng) {
      return json({ error: 'lat and lng query params required' }, 400);
    }
    try {
      const resp = await fetch(
        `https://lokox.devh.in/api/v1/spot?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
        { headers: { Accept: 'application/json' } },
      );
      if (resp.ok) {
        const data = await resp.json();
        return json({ source: 'LIVE', data }, 200, 30);
      }
    } catch {
      // upstream unavailable
    }
    return json({ source: 'ESTIMATED', data: [] }, 200, 30);
  }

  return json({ error: 'Endpoint not found' }, 404);
}
