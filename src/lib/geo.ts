export const EARTH_RADIUS_M = 6_371_000;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function haversineMeters(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeBearing(
  lng1: number,
  lat1: number,
  lng2: number,
  lat2: number
): number {
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export interface PrecomputedSegment {
  /** [lng, lat] coordinates along the track */
  coords: [number, number][];
  /** Cumulative distance in meters at each coordinate */
  cumDist: number[];
  totalDist: number;
}

export function buildSegment(coords: [number, number][]): PrecomputedSegment {
  const cumDist: number[] = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineMeters(
      coords[i - 1][0],
      coords[i - 1][1],
      coords[i][0],
      coords[i][1]
    );
    cumDist.push(total);
  }
  return { coords, cumDist, totalDist: total };
}

export function interpolatePolylineAtDist(
  seg: PrecomputedSegment,
  distM: number
): { lng: number; lat: number; bearing: number } {
  const { coords, cumDist, totalDist } = seg;
  if (coords.length === 0) {
    return { lng: 0, lat: 0, bearing: 0 };
  }
  if (coords.length < 2 || totalDist <= 0.1) {
    return { lng: coords[0][0], lat: coords[0][1], bearing: 0 };
  }

  const target = Math.max(0, Math.min(totalDist, distM));
  if (target === 0) {
    return {
      lng: coords[0][0],
      lat: coords[0][1],
      bearing: computeBearing(
        coords[0][0],
        coords[0][1],
        coords[1][0],
        coords[1][1]
      ),
    };
  }
  if (target >= totalDist) {
    const last = coords[coords.length - 1];
    const prev = coords[coords.length - 2];
    return {
      lng: last[0],
      lat: last[1],
      bearing: computeBearing(prev[0], prev[1], last[0], last[1]),
    };
  }

  // Binary search for segment containing target distance
  let lo = 1;
  let hi = coords.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cumDist[mid] < target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  const i = lo;
  const prevD = cumDist[i - 1];
  const segD = Math.max(0.001, cumDist[i] - prevD);
  const localT = Math.max(0, Math.min(1, (target - prevD) / segD));
  const [lng1, lat1] = coords[i - 1];
  const [lng2, lat2] = coords[i];
  return {
    lng: lng1 + (lng2 - lng1) * localT,
    lat: lat1 + (lat2 - lat1) * localT,
    bearing: computeBearing(lng1, lat1, lng2, lat2),
  };
}

export function interpolateSegment(
  seg: PrecomputedSegment,
  fraction: number
): { lng: number; lat: number; bearing: number } {
  const clamped = Math.max(0, Math.min(1, fraction));
  return interpolatePolylineAtDist(seg, clamped * seg.totalDist);
}

export interface PolylineProjection {
  distM: number;
  lng: number;
  lat: number;
  bearing: number;
  crossTrackM: number;
}

export interface PolylineProjectionOptions {
  hintDistM?: number;
  maxBackM?: number;
  maxForwardM?: number;
  headingDeg?: number;
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return diff;
}

/**
 * Orthogonal projection of a [lng, lat] point onto a precomputed polyline
 * using a local equirectangular tangent-plane approximation (accurate to < 0.1% across Porto AMP).
 * When hintDistM is provided, restricts search to a local route window with optional heading penalty
 * so parallel opposite-direction tracks or roundabouts don't hijack the projection.
 */
export function projectPointOntoPolyline(
  seg: PrecomputedSegment,
  lng: number,
  lat: number,
  options?: PolylineProjectionOptions
): PolylineProjection {
  const { coords, cumDist } = seg;
  if (coords.length === 0) {
    return { distM: 0, lng, lat, bearing: 0, crossTrackM: Infinity };
  }
  if (coords.length === 1) {
    return {
      distM: 0,
      lng: coords[0][0],
      lat: coords[0][1],
      bearing: 0,
      crossTrackM: haversineMeters(lng, lat, coords[0][0], coords[0][1]),
    };
  }

  const cosLat = Math.cos(toRad(lat));
  const metersPerDegLat = 111_320;
  const metersPerDegLng = 111_320 * cosLat;

  const searchRange = (minDist: number, maxDist: number, useHeading: boolean): PolylineProjection => {
    let bestScore = Infinity;
    let bestDistSq = Infinity;
    let bestRouteDist = 0;
    let bestLng = coords[0][0];
    let bestLat = coords[0][1];
    let bestBearing = 0;

    for (let i = 1; i < coords.length; i++) {
      if (cumDist[i] < minDist || cumDist[i - 1] > maxDist) continue;

      const [ax, ay] = coords[i - 1];
      const [bx, by] = coords[i];

      const pax = (ax - lng) * metersPerDegLng;
      const pay = (ay - lat) * metersPerDegLat;
      const pbx = (bx - lng) * metersPerDegLng;
      const pby = (by - lat) * metersPerDegLat;

      const abx = pbx - pax;
      const aby = pby - pay;
      const abLenSq = abx * abx + aby * aby;

      let t = 0;
      if (abLenSq > 1e-6) {
        t = -(pax * abx + pay * aby) / abLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }

      const cx = pax + abx * t;
      const cy = pay + aby * t;
      const distSq = cx * cx + cy * cy;
      const segBearing = computeBearing(ax, ay, bx, by);

      let score = Math.sqrt(distSq);
      if (useHeading && options?.headingDeg !== undefined) {
        const diff = angularDiffDeg(segBearing, options.headingDeg);
        if (diff > 100) score += 80;
        else if (diff > 70) score += 25;
      }

      if (score < bestScore) {
        bestScore = score;
        bestDistSq = distSq;
        bestLng = ax + (bx - ax) * t;
        bestLat = ay + (by - ay) * t;
        bestBearing = segBearing;
        bestRouteDist = cumDist[i - 1] + (cumDist[i] - cumDist[i - 1]) * t;
      }
    }

    return {
      distM: bestRouteDist,
      lng: bestLng,
      lat: bestLat,
      bearing: bestBearing,
      crossTrackM: bestDistSq === Infinity ? Infinity : Math.sqrt(bestDistSq),
    };
  };

  if (typeof options?.hintDistM === "number") {
    const minDist = Math.max(0, options.hintDistM - (options.maxBackM ?? 40));
    const maxDist = options.hintDistM + (options.maxForwardM ?? 450);
    const localHit = searchRange(minDist, maxDist, true);
    if (localHit.crossTrackM <= 120) {
      return localHit;
    }
  }

  return searchRange(-Infinity, Infinity, options?.headingDeg !== undefined);
}

function perpendicularDistanceMeters(
  p: [number, number],
  a: [number, number],
  b: [number, number],
  cosLat: number
): number {
  const mx = 111_320 * cosLat;
  const my = 111_320;
  const px = (p[0] - a[0]) * mx;
  const py = (p[1] - a[1]) * my;
  const bx = (b[0] - a[0]) * mx;
  const by = (b[1] - a[1]) * my;
  const lenSq = bx * bx + by * by;
  if (lenSq <= 1e-6) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  return Math.hypot(px - bx * t, py - by * t);
}

/**
 * Iterative Douglas-Peucker polyline simplification with tolerance in meters.
 */
export function simplifyPolylineDP(
  coords: [number, number][],
  toleranceM: number
): [number, number][] {
  if (coords.length <= 2 || toleranceM <= 0) return coords;

  const cosLat = Math.cos(toRad(coords[Math.floor(coords.length / 2)][1]));
  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;

  const stack: [number, number][] = [[0, coords.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;

    let maxDist = -1;
    let maxIdx = -1;
    const a = coords[start];
    const b = coords[end];

    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistanceMeters(coords[i], a, b, cosLat);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }

    if (maxDist > toleranceM && maxIdx > start) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: [number, number][] = [];
  for (let i = 0; i < coords.length; i++) {
    if (keep[i]) out.push(coords[i]);
  }
  return out;
}

export function normalizeSearchText(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}
