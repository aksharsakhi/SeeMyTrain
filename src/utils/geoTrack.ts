/**
 * Spherical arc-length spline over REAL curved Indian Railways GeoJSON track coordinates.
 * Handles:
 *  - Snapping live GPS (lat, lng) onto the physical curved track
 *  - Detecting forward vs reverse digitization direction using smoothed ±9m chord tangent
 *  - Linear extrapolation past route endpoints so trailing coaches NEVER pile up or z-fight
 *  - Smooth curve-tangent sampling so coaches bend naturally around real curves
 *  - Tesla FSD forward path ribbon slicing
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

/** Move a [lng, lat] point forward along a compass bearing by distanceMeters */
export function offsetLngLat(
  lng: number,
  lat: number,
  bearingDeg: number,
  distanceMeters: number,
): [number, number] {
  if (Math.abs(distanceMeters) < 0.001) return [lng, lat];
  const rad = bearingDeg * DEG2RAD;
  const dLat = (Math.cos(rad) * distanceMeters) / EARTH_RADIUS_M;
  const dLng =
    (Math.sin(rad) * distanceMeters) /
    (EARTH_RADIUS_M * Math.max(0.1, Math.cos(lat * DEG2RAD)));
  return [lng + dLng * RAD2DEG, lat + dLat * RAD2DEG];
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

  /**
   * Return +1 if route digitization aligns with liveBearing, -1 if reversed.
   * Uses smoothed ±15m chord tangent; defaults to +1 if liveBearing is unknown (null).
   */
  detectDirection(alongMeters: number, liveBearingDeg: number | null): 1 | -1 {
    if (this.coords.length < 2 || liveBearingDeg === null || !Number.isFinite(liveBearingDeg)) {
      return 1;
    }
    const p = this.sampleAt(alongMeters, liveBearingDeg, 1, 15);
    const diffRad = ((p.bearing - liveBearingDeg) * Math.PI) / 180;
    return Math.cos(diffRad) >= 0 ? 1 : -1;
  }

  private sampleRaw(s: number, fallbackBearing = 0): TrackPose {
    if (this.coords.length === 0) return { lng: 0, lat: 0, bearing: fallbackBearing };
    if (this.coords.length === 1) {
      return { lng: this.coords[0][0], lat: this.coords[0][1], bearing: fallbackBearing };
    }

    // Extrapolate cleanly past start/end so trailing coaches NEVER pile up!
    if (s < 0) {
      const startBearing = bearingDegrees(
        this.coords[0][0],
        this.coords[0][1],
        this.coords[1][0],
        this.coords[1][1],
      );
      const [lng, lat] = offsetLngLat(this.coords[0][0], this.coords[0][1], startBearing, s);
      return { lng, lat, bearing: startBearing };
    }
    if (s > this.totalMeters) {
      const n = this.coords.length;
      const endBearing = bearingDegrees(
        this.coords[n - 2][0],
        this.coords[n - 2][1],
        this.coords[n - 1][0],
        this.coords[n - 1][1],
      );
      const [lng, lat] = offsetLngLat(
        this.coords[n - 1][0],
        this.coords[n - 1][1],
        endBearing,
        s - this.totalMeters,
      );
      return { lng, lat, bearing: endBearing };
    }

    let lo = 0;
    let hi = this.cumDist.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cumDist[mid] <= s) lo = mid;
      else hi = mid - 1;
    }

    const segStart = this.cumDist[lo];
    const segLen = Math.max(0.001, this.cumDist[lo + 1] - segStart);
    const t = Math.max(0, Math.min(1, (s - segStart) / segLen));
    const a = this.coords[lo];
    const b = this.coords[lo + 1];

    return {
      lng: a[0] + (b[0] - a[0]) * t,
      lat: a[1] + (b[1] - a[1]) * t,
      bearing: bearingDegrees(a[0], a[1], b[0], b[1]),
    };
  }

  /**
   * Sample smooth [lng, lat, bearing] at distance `s` meters along the curved track.
   * Extrapolates cleanly past endpoints and smooths tangent over ±chordMeters.
   */
  sampleAt(s: number, fallbackBearing = 0, dir: 1 | -1 = 1, chordMeters = 9): TrackPose {
    const pos = this.sampleRaw(s, fallbackBearing);
    if (this.totalMeters < 4) {
      return {
        lng: pos.lng,
        lat: pos.lat,
        bearing: dir === 1 ? pos.bearing : (pos.bearing + 180) % 360,
      };
    }
    const pBack = this.sampleRaw(s - chordMeters, pos.bearing);
    const pFwd = this.sampleRaw(s + chordMeters, pos.bearing);
    const chord =
      haversineMeters(pBack.lng, pBack.lat, pFwd.lng, pFwd.lat) > 0.5
        ? bearingDegrees(pBack.lng, pBack.lat, pFwd.lng, pFwd.lat)
        : pos.bearing;
    return {
      lng: pos.lng,
      lat: pos.lat,
      bearing: dir === 1 ? chord : (chord + 180) % 360,
    };
  }

  /** Return a GeoJSON LineString slice [fromS .. toS] for the Tesla FSD forward path ribbon */
  sliceGeoJSON(fromS: number, toS: number, stepMeters = 28): [number, number][] {
    const pts: [number, number][] = [];
    const len = Math.abs(toS - fromS);
    if (len < 1) return pts;
    const dir = toS >= fromS ? 1 : -1;
    const steps = Math.max(2, Math.min(48, Math.ceil(len / stepMeters)));
    for (let i = 0; i <= steps; i++) {
      const p = this.sampleRaw(fromS + dir * (len * (i / steps)));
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
  halfLenMeters = 2000,
): [number, number][] {
  const back = offsetLngLat(lng, lat, bearingDeg, -halfLenMeters);
  const fwd = offsetLngLat(lng, lat, bearingDeg, halfLenMeters);
  return [back, [lng, lat], fwd];
}
