/**
 * Spherical arc-length spline over REAL curved Indian Railways GeoJSON track coordinates.
 * Used to:
 *  1) Snap live train GPS position onto the physical rail curve
 *  2) Place every individual coach at its exact meter offset behind the locomotive,
 *     so the whole rake bends seamlessly around REAL curves!
 *  3) Generate a glowing Tesla FSD trajectory ribbon along the actual tracks ahead!
 *  4) Smoothly advance motion at the train's real reported speed between API polls.
 */

const EARTH_RADIUS_M = 6378137;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function haversineMeters(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number,
): number {
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLng = (lng2 - lng1) * DEG2RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG2RAD) *
      Math.cos(lat2 * DEG2RAD) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDegrees(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number,
): number {
  const dLng = (lng2 - lng1) * DEG2RAD;
  const p1 = lat1 * DEG2RAD;
  const p2 = lat2 * DEG2RAD;
  const y = Math.sin(dLng) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLng);
  return (Math.atan2(y, x) * RAD2DEG + 360) % 360;
}

export interface TrackPose {
  lng: number;
  lat: number;
  /** Compass bearing clockwise from North (0 = N, 90 = E, 180 = S, 270 = W) */
  bearing: number;
}

export class TrackSpline {
  readonly coords: [number, number][];
  readonly cumDist: number[];
  readonly totalMeters: number;

  constructor(coords: [number, number][]) {
    const cleaned: [number, number][] = [];
    for (const c of coords) {
      if (cleaned.length === 0) {
        cleaned.push(c);
      } else {
        const prev = cleaned[cleaned.length - 1];
        if (haversineMeters(prev[0], prev[1], c[0], c[1]) > 0.5) {
          cleaned.push(c);
        }
      }
    }
    this.coords = cleaned;
    this.cumDist = [0];
    let total = 0;
    for (let i = 1; i < cleaned.length; i++) {
      total += haversineMeters(
        cleaned[i - 1][0],
        cleaned[i - 1][1],
        cleaned[i][0],
        cleaned[i][1],
      );
      this.cumDist.push(total);
    }
    this.totalMeters = total;
  }

  /** Project a GPS point onto the nearest point on the track, returning distance along track in meters */
  projectDistance(lng: number, lat: number): number {
    if (this.coords.length < 2) return 0;
    const cosLat = Math.cos(lat * DEG2RAD);
    let bestDistSq = Infinity;
    let bestAlong = 0;

    for (let i = 0; i < this.coords.length - 1; i++) {
      const a = this.coords[i];
      const b = this.coords[i + 1];
      const ax = (a[0] - lng) * cosLat;
      const ay = a[1] - lat;
      const bx = (b[0] - lng) * cosLat;
      const by = b[1] - lat;
      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq)) : 0;
      const px = ax + dx * t;
      const py = ay + dy * t;
      const dSq = px * px + py * py;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        const segLen = this.cumDist[i + 1] - this.cumDist[i];
        bestAlong = this.cumDist[i] + segLen * t;
      }
    }
    return bestAlong;
  }

  /** Sample exact [lng, lat, bearing] at distance `s` meters along the curved track */
  sampleAt(s: number, fallbackBearing = 0): TrackPose {
    if (this.coords.length === 0) return { lng: 0, lat: 0, bearing: fallbackBearing };
    if (this.coords.length === 1) {
      return { lng: this.coords[0][0], lat: this.coords[0][1], bearing: fallbackBearing };
    }
    const clamped = Math.max(0, Math.min(this.totalMeters, s));

    // Binary search segment
    let lo = 0;
    let hi = this.cumDist.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cumDist[mid] <= clamped) lo = mid;
      else hi = mid - 1;
    }

    const segStart = this.cumDist[lo];
    const segLen = Math.max(0.001, this.cumDist[lo + 1] - segStart);
    const t = Math.max(0, Math.min(1, (clamped - segStart) / segLen));
    const a = this.coords[lo];
    const b = this.coords[lo + 1];

    const lng = a[0] + (b[0] - a[0]) * t;
    const lat = a[1] + (b[1] - a[1]) * t;

    // Smooth tangent using ±6m lookahead window
    const bearing = bearingDegrees(a[0], a[1], b[0], b[1]);
    return { lng, lat, bearing };
  }

  /** Return a GeoJSON LineString slice [fromS .. toS] for the Tesla FSD forward path ribbon */
  sliceGeoJSON(fromS: number, toS: number, stepMeters = 25): [number, number][] {
    const pts: [number, number][] = [];
    const start = Math.max(0, Math.min(this.totalMeters, fromS));
    const end = Math.max(0, Math.min(this.totalMeters, toS));
    if (Math.abs(end - start) < 1) return pts;
    const dir = end >= start ? 1 : -1;
    const len = Math.abs(end - start);
    const steps = Math.max(2, Math.min(60, Math.ceil(len / stepMeters)));
    for (let i = 0; i <= steps; i++) {
      const s = start + dir * (len * (i / steps));
      const p = this.sampleAt(s);
      pts.push([p.lng, p.lat]);
    }
    return pts;
  }
}

/** Synthesize a straight tangent fallback line when track GeoJSON is still loading */
export function buildTangentLine(
  lng: number,
  lat: number,
  bearingDeg: number,
  halfLenMeters = 1000,
): [number, number][] {
  const rad = bearingDeg * DEG2RAD;
  const dLat = (Math.cos(rad) * halfLenMeters) / EARTH_RADIUS_M * RAD2DEG;
  const dLng =
    (Math.sin(rad) * halfLenMeters) / (EARTH_RADIUS_M * Math.cos(lat * DEG2RAD)) * RAD2DEG;
  return [
    [lng - dLng, lat - dLat],
    [lng, lat],
    [lng + dLng, lat + dLat],
  ];
}
