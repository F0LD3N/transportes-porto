import stationsRaw from "@/data/stations.json";
import linesRaw from "@/data/lines.json";
import schedulesRaw from "@/data/schedules.json";
import {
  buildSegment,
  computeBearing,
  haversineMeters,
  interpolateSegment,
  normalizeSearchText,
  type PrecomputedSegment,
} from "@/lib/geo";
import {
  DAY_SEC,
  formatClock,
  formatClockShort,
  formatDistance,
  formatEta,
  getPortoDaySeconds,
  getPortoTimeInfo,
  isMetroServiceOpen,
  normalizeDaySec,
  type ServiceDayType,
} from "@/lib/time";
import type {
  ActiveTrain,
  LineId,
  MetroLine,
  RoutePattern,
  Station,
  UpcomingDeparture,
} from "@/types/metro";

export {
  computeBearing,
  formatClock,
  formatClockShort,
  formatDistance,
  formatEta,
  haversineMeters,
  isMetroServiceOpen,
  normalizeSearchText,
};

export const PORTO_CENTER: { lng: number; lat: number; zoom: number } = {
  lng: -8.6291,
  lat: 41.1579,
  zoom: 12.9,
};

/** Navigable bounds covering the entire Área Metropolitana do Porto + CP Urbanos (Aveiro, Braga, Guimarães, Marco) */
export const AMP_MAX_BOUNDS: [[number, number], [number, number]] = [
  [-9.05, 40.55],
  [-7.95, 41.65],
];

/** Alias kept for backwards compatibility */
export const PORTO_MAX_BOUNDS = AMP_MAX_BOUNDS;

export interface StationWithSearch extends Station {
  normName: string;
  normMunicipality: string;
}

export const stations: Station[] = stationsRaw as Station[];
export const stationsWithSearch: StationWithSearch[] = stations.map((s) => ({
  ...s,
  normName: normalizeSearchText(s.name),
  normMunicipality: s.municipality ? normalizeSearchText(s.municipality) : "",
}));
export const lines: MetroLine[] = linesRaw as MetroLine[];
export const schedules: RoutePattern[] = schedulesRaw as RoutePattern[];

export const stationMap = new Map<string, Station>(
  stations.map((s) => [s.id, s])
);
export const lineMap = new Map<LineId, MetroLine>(lines.map((l) => [l.id, l]));

interface PrecomputedPattern extends RoutePattern {
  segments: PrecomputedSegment[];
  totalDurationSec: number;
  stationIndexMap: Map<string, number>;
  /** Filtered departures omitting overnight closure (01:05–05:55) when serviceType is unset */
  activeDeparturesSec: number[];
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

const NIGHT_CLOSE_START_SEC = 1 * 3600 + 5 * 60; // 01:05
const NIGHT_CLOSE_END_SEC = 5 * 3600 + 55 * 60; // 05:55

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

    const hasExplicitService = Boolean(
      pattern.serviceType && pattern.serviceType !== "all"
    );
    const activeDeparturesSec = hasExplicitService
      ? pattern.departuresSec
      : pattern.departuresSec.filter((dep) => {
          const norm = normalizeDaySec(dep);
          return !(norm > NIGHT_CLOSE_START_SEC && norm < NIGHT_CLOSE_END_SEC);
        });

    return {
      ...pattern,
      segments,
      totalDurationSec,
      stationIndexMap,
      activeDeparturesSec,
    };
  });
}

const precomputedPatterns = precomputePatterns();
const DAY_OFFSETS = [-DAY_SEC, 0, DAY_SEC];

function matchesServiceDay(
  pattern: PrecomputedPattern,
  dayType?: ServiceDayType
): boolean {
  if (!dayType || !pattern.serviceType || pattern.serviceType === "all") {
    return true;
  }
  return pattern.serviceType === dayType;
}

export function isMetroOperating(nowSec?: number): boolean {
  const sec = nowSec ?? getPortoDaySeconds();
  return isMetroServiceOpen(sec);
}

export function getLocalDaySeconds(date: Date = new Date()): number {
  return getPortoTimeInfo(date).daySeconds;
}

export function computeActiveTrains(
  nowSec: number,
  visibleLines?: Set<LineId>,
  dayType?: ServiceDayType
): ActiveTrain[] {
  const nowNorm = normalizeDaySec(nowSec);
  const effectiveDayType = dayType ?? getPortoTimeInfo().dayType;
  const active: ActiveTrain[] = [];

  for (const pattern of precomputedPatterns) {
    if (visibleLines && !visibleLines.has(pattern.lineId)) continue;
    if (!matchesServiceDay(pattern, effectiveDayType)) continue;

    const {
      arrivalOffsetsSec,
      dwellSec,
      stationIds,
      segments,
      totalDurationSec,
      activeDeparturesSec,
    } = pattern;
    const lastIdx = stationIds.length - 1;

    for (const dayOffset of DAY_OFFSETS) {
      for (let dIdx = 0; dIdx < activeDeparturesSec.length; dIdx++) {
        const depStart = activeDeparturesSec[dIdx] + dayOffset;
        const t = nowNorm - depStart;
        if (t < 0 || t >= totalDurationSec) continue;

        const tripId = `${pattern.patternId}_${dIdx}`;

        for (let i = 0; i <= lastIdx; i++) {
          const arrI = arrivalOffsetsSec[i];
          const depI = arrI + dwellSec[i];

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

          if (i < lastIdx) {
            const nextArr = arrivalOffsetsSec[i + 1];
            if (t > depI && t < nextArr) {
              const span = Math.max(1, nextArr - depI);
              const u = (t - depI) / span;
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
  maxPerDirection = 20,
  dayType?: ServiceDayType
): UpcomingDeparture[] {
  const nowNorm = normalizeDaySec(nowSec);
  const effectiveDayType = dayType ?? getPortoTimeInfo().dayType;
  const grouped = new Map<string, UpcomingDeparture[]>();

  for (const pattern of precomputedPatterns) {
    if (visibleLines && !visibleLines.has(pattern.lineId)) continue;
    if (!matchesServiceDay(pattern, effectiveDayType)) continue;

    const stIdx = pattern.stationIndexMap.get(stationId);
    if (stIdx === undefined) continue;
    if (stIdx === pattern.stationIds.length - 1) continue;

    const arrOffset = pattern.arrivalOffsetsSec[stIdx];
    const depOffset = arrOffset + pattern.dwellSec[stIdx];
    const key = `${pattern.lineId}|${pattern.direction}`;
    const list: UpcomingDeparture[] = [];

    for (const dayOffset of DAY_OFFSETS) {
      for (let dIdx = 0; dIdx < pattern.activeDeparturesSec.length; dIdx++) {
        const depStart = pattern.activeDeparturesSec[dIdx] + dayOffset;
        const arrTime = depStart + arrOffset;
        const depTime = depStart + depOffset;
        const eta = arrTime - nowNorm;

        if (nowNorm >= arrTime && nowNorm <= depTime) {
          list.push({
            tripId: `${pattern.patternId}_${dIdx}`,
            lineId: pattern.lineId,
            direction: pattern.direction,
            headsign: pattern.headsign,
            etaSec: 0,
            status: "at_station",
          });
        } else if (eta > 0 && eta <= 59 * 60) {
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
  return ids
    .map((id) => stationMap.get(id))
    .filter((s): s is Station => Boolean(s));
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

export function findNearbyMetroStations(
  lng: number,
  lat: number,
  maxDistM = 250,
  limit = 3
): { station: Station; distanceM: number }[] {
  const latPad = maxDistM / 111_000;
  const lngPad = maxDistM / (111_000 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const hits: { station: Station; distanceM: number }[] = [];

  for (const s of stations) {
    if (
      Math.abs(s.lat - lat) > latPad ||
      Math.abs(s.lng - lng) > lngPad
    ) {
      continue;
    }
    const distanceM = Math.round(haversineMeters(lng, lat, s.lng, s.lat));
    if (distanceM <= maxDistM) {
      hits.push({ station: s, distanceM });
    }
  }

  hits.sort((a, b) => a.distanceM - b.distanceM);
  return hits.slice(0, limit);
}
