import stationsRaw from "@/data/stations.json";
import linesRaw from "@/data/lines.json";
import schedulesRaw from "@/data/schedules.json";
import type {
  ActiveTrain,
  LineId,
  MetroLine,
  RoutePattern,
  Station,
  UpcomingDeparture,
} from "@/types/metro";

export const PORTO_CENTER: { lng: number; lat: number; zoom: number } = {
  lng: -8.6291,
  lat: 41.1579,
  zoom: 12.9,
};

/** Navigable bounds covering the entire Metro do Porto network [SW, NE] in [lng, lat] */
export const PORTO_MAX_BOUNDS: [[number, number], [number, number]] = [
  [-8.82, 41.08],
  [-8.48, 41.43],
];

export const stations: Station[] = stationsRaw as Station[];
export const lines: MetroLine[] = linesRaw as MetroLine[];
export const schedules: RoutePattern[] = schedulesRaw as RoutePattern[];

export const stationMap = new Map<string, Station>(
  stations.map((s) => [s.id, s])
);
export const lineMap = new Map<LineId, MetroLine>(lines.map((l) => [l.id, l]));

interface PrecomputedSegment {
  /** [lng, lat] coordinates along the track from station i to station i+1 */
  coords: [number, number][];
  /** Cumulative distance in meters at each coordinate */
  cumDist: number[];
  totalDist: number;
}

interface PrecomputedPattern extends RoutePattern {
  segments: PrecomputedSegment[];
  totalDurationSec: number;
  stationIndexMap: Map<string, number>;
}

const EARTH_RADIUS_M = 6371000;
const DAY_SEC = 86400;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function haversineMeters(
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

function computeBearing(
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
  const theta = Math.atan2(y, x);
  return (toDeg(theta) + 360) % 360;
}

function buildSegment(coords: [number, number][]): PrecomputedSegment {
  const cumDist: number[] = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const d = haversineMeters(
      coords[i - 1][0],
      coords[i - 1][1],
      coords[i][0],
      coords[i][1]
    );
    total += d;
    cumDist.push(total);
  }
  return { coords, cumDist, totalDist: total };
}

function findNearestVertexIndex(
  shape: [number, number][],
  station: Station,
  startIdx: number
): number {
  let bestIdx = startIdx;
  let bestDist = Infinity;
  for (let i = startIdx; i < shape.length; i++) {
    const d = haversineMeters(
      shape[i][0],
      shape[i][1],
      station.lng,
      station.lat
    );
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
      if (d < 1) break;
    }
  }
  return bestIdx;
}

function precomputePatterns(): PrecomputedPattern[] {
  return schedules.map((pattern) => {
    const line = lineMap.get(pattern.lineId);
    const baseShape = line ? line.shape : [];
    const shape =
      pattern.direction === 1 ? [...baseShape].reverse() : baseShape;

    const matchIndices: number[] = [];
    let cursor = 0;
    for (const sid of pattern.stationIds) {
      const st = stationMap.get(sid);
      if (!st || shape.length === 0) {
        matchIndices.push(cursor);
        continue;
      }
      const idx = findNearestVertexIndex(shape, st, cursor);
      matchIndices.push(idx);
      cursor = idx;
    }

    const segments: PrecomputedSegment[] = [];
    for (let i = 0; i < pattern.stationIds.length - 1; i++) {
      const fromSt = stationMap.get(pattern.stationIds[i]);
      const toSt = stationMap.get(pattern.stationIds[i + 1]);
      const idxA = matchIndices[i];
      const idxB = matchIndices[i + 1];

      let segCoords: [number, number][];
      if (shape.length > 1 && idxB > idxA) {
        segCoords = shape.slice(idxA, idxB + 1);
      } else if (fromSt && toSt) {
        segCoords = [
          [fromSt.lng, fromSt.lat],
          [toSt.lng, toSt.lat],
        ];
      } else {
        segCoords = [
          [PORTO_CENTER.lng, PORTO_CENTER.lat],
          [PORTO_CENTER.lng, PORTO_CENTER.lat],
        ];
      }

      // Snap exact endpoints to station positions for zero jitter at stops
      if (fromSt) {
        segCoords = [[fromSt.lng, fromSt.lat], ...segCoords.slice(1)];
      }
      if (toSt) {
        segCoords = [...segCoords.slice(0, -1), [toSt.lng, toSt.lat]];
      }

      segments.push(buildSegment(segCoords));
    }

    const lastIdx = pattern.arrivalOffsetsSec.length - 1;
    const totalDurationSec =
      pattern.arrivalOffsetsSec[lastIdx] + pattern.dwellSec[lastIdx];

    const stationIndexMap = new Map<string, number>();
    pattern.stationIds.forEach((sid, idx) => {
      if (!stationIndexMap.has(sid)) {
        stationIndexMap.set(sid, idx);
      }
    });

    return {
      ...pattern,
      segments,
      totalDurationSec,
      stationIndexMap,
    };
  });
}

const precomputedPatterns = precomputePatterns();

function interpolateSegment(
  seg: PrecomputedSegment,
  fraction: number
): { lng: number; lat: number; bearing: number } {
  const clamped = Math.max(0, Math.min(1, fraction));
  const { coords, cumDist, totalDist } = seg;

  if (coords.length < 2 || totalDist <= 0.1) {
    return { lng: coords[0][0], lat: coords[0][1], bearing: 0 };
  }

  const targetDist = clamped * totalDist;
  for (let i = 1; i < coords.length; i++) {
    if (cumDist[i] >= targetDist || i === coords.length - 1) {
      const prevD = cumDist[i - 1];
      const segD = Math.max(0.001, cumDist[i] - prevD);
      const localT = Math.max(0, Math.min(1, (targetDist - prevD) / segD));
      const [lng1, lat1] = coords[i - 1];
      const [lng2, lat2] = coords[i];
      return {
        lng: lng1 + (lng2 - lng1) * localT,
        lat: lat1 + (lat2 - lat1) * localT,
        bearing: computeBearing(lng1, lat1, lng2, lat2),
      };
    }
  }

  const last = coords[coords.length - 1];
  const prev = coords[coords.length - 2];
  return {
    lng: last[0],
    lat: last[1],
    bearing: computeBearing(prev[0], prev[1], last[0], last[1]),
  };
}

function normalizeDaySec(sec: number): number {
  return ((sec % DAY_SEC) + DAY_SEC) % DAY_SEC;
}

const DAY_OFFSETS = [-DAY_SEC, 0, DAY_SEC];

export function computeActiveTrains(
  nowSec: number,
  visibleLines?: Set<LineId>
): ActiveTrain[] {
  const nowNorm = normalizeDaySec(nowSec);
  const active: ActiveTrain[] = [];

  for (const pattern of precomputedPatterns) {
    if (visibleLines && !visibleLines.has(pattern.lineId)) continue;

    const { arrivalOffsetsSec, dwellSec, stationIds, segments, totalDurationSec } =
      pattern;
    const lastIdx = stationIds.length - 1;

    for (const dayOffset of DAY_OFFSETS) {
      for (let dIdx = 0; dIdx < pattern.departuresSec.length; dIdx++) {
        const depStart = pattern.departuresSec[dIdx] + dayOffset;
        const t = nowNorm - depStart;
        if (t < 0 || t >= totalDurationSec) continue;

        const tripId = `${pattern.patternId}_${dIdx}`;

        for (let i = 0; i <= lastIdx; i++) {
          const arrI = arrivalOffsetsSec[i];
          const depI = arrI + dwellSec[i];

          // Dwelling at station i
          if (t >= arrI && t <= depI) {
            const st = stationMap.get(stationIds[i]);
            if (!st) break;
            const nextIdx = i < lastIdx ? i + 1 : i;
            const prevIdx = i > 0 ? i - 1 : i;
            const nextSt = stationMap.get(stationIds[nextIdx]) ?? st;
            const prevSt = stationMap.get(stationIds[prevIdx]) ?? st;

            let bearing = 0;
            if (i < lastIdx && segments[i]) {
              bearing = interpolateSegment(segments[i], 0).bearing;
            } else if (i > 0 && segments[i - 1]) {
              bearing = interpolateSegment(segments[i - 1], 1).bearing;
            }

            active.push({
              tripId,
              lineId: pattern.lineId,
              direction: pattern.direction,
              headsign: pattern.headsign,
              lat: st.lat,
              lng: st.lng,
              bearing,
              status: "stopped",
              fromStationId: i < lastIdx ? st.id : prevSt.id,
              fromStationName: i < lastIdx ? st.name : prevSt.name,
              toStationId: i < lastIdx ? nextSt.id : st.id,
              toStationName: i < lastIdx ? nextSt.name : st.name,
              segmentProgress: i < lastIdx ? 0 : 1,
              etaNextSec: Math.max(0, Math.ceil(depI - t)),
              distanceToNextM: 0,
            });
            break;
          }

          // Moving between station i and station i+1
          if (i < lastIdx) {
            const nextArr = arrivalOffsetsSec[i + 1];
            if (t > depI && t < nextArr) {
              const span = Math.max(1, nextArr - depI);
              const u = (t - depI) / span;
              // Gentle acceleration and braking curve while keeping motion lively
              const eased =
                0.35 * (0.5 - 0.5 * Math.cos(Math.PI * u)) + 0.65 * u;
              const interp = interpolateSegment(segments[i], eased);
              const fromSt = stationMap.get(stationIds[i]);
              const toSt = stationMap.get(stationIds[i + 1]);

              active.push({
                tripId,
                lineId: pattern.lineId,
                direction: pattern.direction,
                headsign: pattern.headsign,
                lat: interp.lat,
                lng: interp.lng,
                bearing: interp.bearing,
                status: "moving",
                fromStationId: fromSt?.id ?? stationIds[i],
                fromStationName: fromSt?.name ?? stationIds[i],
                toStationId: toSt?.id ?? stationIds[i + 1],
                toStationName: toSt?.name ?? stationIds[i + 1],
                segmentProgress: u,
                etaNextSec: Math.max(1, Math.ceil(nextArr - t)),
                distanceToNextM: Math.max(
                  10,
                  Math.round(segments[i].totalDist * (1 - eased))
                ),
              });
              break;
            }
          }
        }
      }
    }
  }

  return active;
}

export function getUpcomingDepartures(
  stationId: string,
  nowSec: number,
  visibleLines?: Set<LineId>,
  maxPerDirection = 3
): UpcomingDeparture[] {
  const nowNorm = normalizeDaySec(nowSec);
  const grouped = new Map<string, UpcomingDeparture[]>();

  for (const pattern of precomputedPatterns) {
    if (visibleLines && !visibleLines.has(pattern.lineId)) continue;
    const stIdx = pattern.stationIndexMap.get(stationId);
    if (stIdx === undefined) continue;
    // Skip terminal arrival where train ends trip
    if (stIdx === pattern.stationIds.length - 1) continue;

    const arrOffset = pattern.arrivalOffsetsSec[stIdx];
    const depOffset = arrOffset + pattern.dwellSec[stIdx];
    const key = `${pattern.lineId}|${pattern.direction}`;
    const list: UpcomingDeparture[] = [];

    for (const dayOffset of DAY_OFFSETS) {
      for (let dIdx = 0; dIdx < pattern.departuresSec.length; dIdx++) {
        const depStart = pattern.departuresSec[dIdx] + dayOffset;
        const arrTime = depStart + arrOffset;
        const depTime = depStart + depOffset;
        const eta = arrTime - nowNorm;

        // Currently dwelling at station
        if (nowNorm >= arrTime && nowNorm <= depTime) {
          list.push({
            tripId: `${pattern.patternId}_${dIdx}`,
            lineId: pattern.lineId,
            direction: pattern.direction,
            headsign: pattern.headsign,
            etaSec: 0,
            status: "at_station",
          });
        } else if (eta > 0 && eta <= 3600) {
          list.push({
            tripId: `${pattern.patternId}_${dIdx}`,
            lineId: pattern.lineId,
            direction: pattern.direction,
            headsign: pattern.headsign,
            etaSec: Math.ceil(eta),
            status: eta <= 75 ? "arriving" : "scheduled",
          });
        }
      }
    }

    list.sort((a, b) => a.etaSec - b.etaSec);
    const existing = grouped.get(key) ?? [];
    grouped.set(
      key,
      [...existing, ...list]
        .sort((a, b) => a.etaSec - b.etaSec)
        .slice(0, maxPerDirection)
    );
  }

  const results: UpcomingDeparture[] = [];
  for (const list of grouped.values()) {
    results.push(...list);
  }
  results.sort((a, b) => {
    if (a.etaSec !== b.etaSec) return a.etaSec - b.etaSec;
    return a.lineId.localeCompare(b.lineId);
  });
  return results;
}

export function normalizeSearchText(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function getLocalDaySeconds(date: Date = new Date()): number {
  return (
    date.getHours() * 3600 +
    date.getMinutes() * 60 +
    date.getSeconds() +
    date.getMilliseconds() / 1000
  );
}

export function formatClock(sec: number): string {
  const norm = Math.floor(normalizeDaySec(sec));
  const h = Math.floor(norm / 3600);
  const m = Math.floor((norm % 3600) / 60);
  const s = norm % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatClockShort(sec: number): string {
  const norm = Math.floor(normalizeDaySec(sec));
  const h = Math.floor(norm / 3600);
  const m = Math.floor((norm % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatDistance(meters: number): string {
  if (meters <= 0) return "0 m";
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

export function formatEta(sec: number): string {
  if (sec <= 0) return "Agora";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m >= 10) return `${m} min`;
  return s >= 15 ? `${m}m ${s}s` : `${m} min`;
}

export function getLineBounds(
  lineId: LineId
): [[number, number], [number, number]] | null {
  const line = lineMap.get(lineId);
  if (!line || line.shape.length === 0) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of line.shape) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

export function getLineStationsForDirection(
  lineId: LineId,
  direction: 0 | 1
): Station[] {
  const line = lineMap.get(lineId);
  if (!line) return [];
  const ids = direction === 1 ? [...line.stationIds].reverse() : line.stationIds;
  return ids.map((id) => stationMap.get(id)).filter((s): s is Station => Boolean(s));
}

export function getTrainUpcomingStops(
  train: ActiveTrain
): { stationId: string; stationName: string; etaSec: number }[] {
  const pattern = precomputedPatterns.find(
    (p) => p.lineId === train.lineId && p.direction === train.direction
  );
  if (!pattern) return [];

  const toIdx = pattern.stationIndexMap.get(train.toStationId);
  if (toIdx === undefined) return [];

  const results: { stationId: string; stationName: string; etaSec: number }[] =
    [];
  const baseArrOffset = pattern.arrivalOffsetsSec[toIdx] ?? 0;

  for (let i = toIdx; i < pattern.stationIds.length; i++) {
    const sid = pattern.stationIds[i];
    const st = stationMap.get(sid);
    if (!st) continue;
    const deltaSec = Math.max(
      0,
      (pattern.arrivalOffsetsSec[i] ?? baseArrOffset) - baseArrOffset
    );
    const etaSec =
      i === toIdx
        ? train.status === "stopped"
          ? 0
          : train.etaNextSec
        : (train.status === "stopped" ? 0 : train.etaNextSec) + deltaSec;
    results.push({
      stationId: st.id,
      stationName: st.name,
      etaSec: Math.round(etaSec),
    });
  }

  return results;
}
