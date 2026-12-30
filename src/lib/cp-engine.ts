import stationsRaw from "@/data/cp-stations.json";
import linesRaw from "@/data/cp-lines.json";
import schedulesRaw from "@/data/cp-schedules.json";
import {
  buildSegment,
  haversineMeters,
  interpolateSegment,
  normalizeSearchText,
  type PrecomputedSegment,
} from "@/lib/geo";
import {
  DAY_SEC,
  formatClockShort,
  getPortoTimeInfo,
  normalizeDaySec,
  type ServiceDayType,
} from "@/lib/time";
import { PORTO_CENTER } from "@/lib/metro-engine";
import type {
  ActiveCpTrain,
  CpLine,
  CpLineId,
  CpRoutePattern,
  CpStation,
  CpUpcomingDeparture,
} from "@/types/cp";

export interface CpStationWithSearch extends CpStation {
  normName: string;
}

export const cpStations: CpStation[] = stationsRaw as CpStation[];
export const cpStationsWithSearch: CpStationWithSearch[] = cpStations.map((s) => ({
  ...s,
  normName: normalizeSearchText(s.name),
}));
export const cpLines: CpLine[] = linesRaw as CpLine[];
export const cpSchedules: CpRoutePattern[] = schedulesRaw as CpRoutePattern[];

export const cpStationMap = new Map<string, CpStation>(
  cpStations.map((s) => [s.id, s])
);
export const cpLineMap = new Map<CpLineId, CpLine>(cpLines.map((l) => [l.id, l]));

interface PrecomputedCpPattern extends CpRoutePattern {
  segments: PrecomputedSegment[];
  totalDurationSec: number;
  stationIndexMap: Map<string, number>;
}

function findNearestVertexIndex(
  shape: [number, number][],
  station: CpStation,
  startIdx: number
): number {
  let bestIdx = startIdx;
  let bestDist = Infinity;
  for (let i = startIdx; i < shape.length; i++) {
    const d = haversineMeters(shape[i][0], shape[i][1], station.lng, station.lat);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
      if (d < 1) break;
    }
  }
  return bestIdx;
}

function precomputePatterns(): PrecomputedCpPattern[] {
  return cpSchedules.map((pattern) => {
    const line = cpLineMap.get(pattern.lineId);
    const baseShape = line ? line.shape : [];
    const shape = pattern.direction === 1 ? [...baseShape].reverse() : baseShape;

    const matchIndices: number[] = [];
    let cursor = 0;
    for (const sid of pattern.stationIds) {
      const st = cpStationMap.get(sid);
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
      const fromSt = cpStationMap.get(pattern.stationIds[i]);
      const toSt = cpStationMap.get(pattern.stationIds[i + 1]);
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

      if (fromSt) segCoords = [[fromSt.lng, fromSt.lat], ...segCoords.slice(1)];
      if (toSt) segCoords = [...segCoords.slice(0, -1), [toSt.lng, toSt.lat]];
      segments.push(buildSegment(segCoords));
    }

    const lastIdx = pattern.arrivalOffsetsSec.length - 1;
    const totalDurationSec =
      pattern.arrivalOffsetsSec[lastIdx] + pattern.dwellSec[lastIdx];

    const stationIndexMap = new Map<string, number>();
    pattern.stationIds.forEach((sid, idx) => {
      if (!stationIndexMap.has(sid)) stationIndexMap.set(sid, idx);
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
const DAY_OFFSETS = [-DAY_SEC, 0, DAY_SEC];

function matchesServiceDay(
  pattern: PrecomputedCpPattern,
  dayType?: ServiceDayType
): boolean {
  if (!dayType || !pattern.serviceType || pattern.serviceType === "all") {
    return true;
  }
  return pattern.serviceType === dayType;
}

export function computeActiveCpTrains(
  nowSec: number,
  visibleLines?: Set<CpLineId>,
  dayType?: ServiceDayType
): ActiveCpTrain[] {
  const nowNorm = normalizeDaySec(nowSec);
  const effectiveDayType = dayType ?? getPortoTimeInfo().dayType;
  const active: ActiveCpTrain[] = [];

  for (const pattern of precomputedPatterns) {
    if (visibleLines && !visibleLines.has(pattern.lineId)) continue;
    if (!matchesServiceDay(pattern, effectiveDayType)) continue;

    const {
      arrivalOffsetsSec,
      dwellSec,
      stationIds,
      segments,
      totalDurationSec,
      departuresSec,
    } = pattern;
    const lastIdx = stationIds.length - 1;

    for (const dayOffset of DAY_OFFSETS) {
      for (let dIdx = 0; dIdx < departuresSec.length; dIdx++) {
        const depStart = departuresSec[dIdx] + dayOffset;
        const t = nowNorm - depStart;
        if (t < 0 || t >= totalDurationSec) continue;

        const tripId = `cp_${pattern.patternId}_${dIdx}`;

        for (let i = 0; i <= lastIdx; i++) {
          const arrI = arrivalOffsetsSec[i];
          const depI = arrI + dwellSec[i];

          if (t >= arrI && t <= depI) {
            const st = cpStationMap.get(stationIds[i]);
            if (!st) break;
            const nextIdx = i < lastIdx ? i + 1 : i;
            const prevIdx = i > 0 ? i - 1 : i;
            const nextSt = cpStationMap.get(stationIds[nextIdx]) ?? st;
            const prevSt = cpStationMap.get(stationIds[prevIdx]) ?? st;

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
                0.25 * (0.5 - 0.5 * Math.cos(Math.PI * u)) + 0.75 * u;
              const interp = interpolateSegment(segments[i], eased);
              const fromSt = cpStationMap.get(stationIds[i]);
              const toSt = cpStationMap.get(stationIds[i + 1]);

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

export function getCpUpcomingDepartures(
  stationId: string,
  nowSec: number,
  visibleLines?: Set<CpLineId>,
  maxPerDirection = 20,
  dayType?: ServiceDayType
): CpUpcomingDeparture[] {
  const nowNorm = normalizeDaySec(nowSec);
  const effectiveDayType = dayType ?? getPortoTimeInfo().dayType;
  const grouped = new Map<string, CpUpcomingDeparture[]>();

  for (const pattern of precomputedPatterns) {
    if (visibleLines && !visibleLines.has(pattern.lineId)) continue;
    if (!matchesServiceDay(pattern, effectiveDayType)) continue;

    const stIdx = pattern.stationIndexMap.get(stationId);
    if (stIdx === undefined) continue;
    if (stIdx === pattern.stationIds.length - 1) continue;

    const arrOffset = pattern.arrivalOffsetsSec[stIdx];
    const depOffset = arrOffset + pattern.dwellSec[stIdx];
    const key = `${pattern.lineId}|${pattern.direction}`;
    const list: CpUpcomingDeparture[] = [];

    for (const dayOffset of DAY_OFFSETS) {
      for (let dIdx = 0; dIdx < pattern.departuresSec.length; dIdx++) {
        const depStart = pattern.departuresSec[dIdx] + dayOffset;
        const arrTime = depStart + arrOffset;
        const depTime = depStart + depOffset;
        const eta = arrTime - nowNorm;

        if (nowNorm >= arrTime && nowNorm <= depTime) {
          const schedSec = normalizeDaySec(arrTime);
          list.push({
            tripId: `cp_${pattern.patternId}_${dIdx}`,
            lineId: pattern.lineId,
            direction: pattern.direction,
            headsign: pattern.headsign,
            etaSec: 0,
            status: "at_station",
            scheduledSec: schedSec,
            scheduledClock: formatClockShort(schedSec),
          });
        } else if (eta > 0 && eta <= 59 * 60) {
          const schedSec = normalizeDaySec(arrTime);
          list.push({
            tripId: `cp_${pattern.patternId}_${dIdx}`,
            lineId: pattern.lineId,
            direction: pattern.direction,
            headsign: pattern.headsign,
            etaSec: Math.ceil(eta),
            status: eta <= 120 ? "arriving" : "scheduled",
            scheduledSec: schedSec,
            scheduledClock: formatClockShort(schedSec),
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

  const results: CpUpcomingDeparture[] = [];
  for (const list of grouped.values()) results.push(...list);
  results.sort((a, b) => {
    if (a.etaSec !== b.etaSec) return a.etaSec - b.etaSec;
    return a.lineId.localeCompare(b.lineId);
  });
  return results;
}

export function getCpLineBounds(
  lineId: CpLineId
): [[number, number], [number, number]] | null {
  const line = cpLineMap.get(lineId);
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

export function getCpTrainUpcomingStops(
  train: ActiveCpTrain
): { stationId: string; stationName: string; etaSec: number }[] {
  const pattern = precomputedPatterns.find(
    (p) =>
      p.lineId === train.lineId &&
      p.direction === train.direction &&
      p.headsign === train.headsign &&
      p.stationIndexMap.has(train.toStationId)
  ) ??
    precomputedPatterns.find(
      (p) => p.lineId === train.lineId && p.direction === train.direction
    );
  if (!pattern) return [];

  const toIdx = pattern.stationIndexMap.get(train.toStationId);
  if (toIdx === undefined) return [];

  const results: { stationId: string; stationName: string; etaSec: number }[] = [];
  const baseArrOffset = pattern.arrivalOffsetsSec[toIdx] ?? 0;

  for (let i = toIdx; i < pattern.stationIds.length; i++) {
    const sid = pattern.stationIds[i];
    const st = cpStationMap.get(sid);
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

export function findNearbyCpStations(
  lng: number,
  lat: number,
  maxDistM = 350,
  limit = 3
): { station: CpStation; distanceM: number }[] {
  const latPad = maxDistM / 111_000;
  const lngPad =
    maxDistM / (111_000 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const hits: { station: CpStation; distanceM: number }[] = [];

  for (const s of cpStations) {
    if (Math.abs(s.lat - lat) > latPad || Math.abs(s.lng - lng) > lngPad) {
      continue;
    }
    const distanceM = Math.round(haversineMeters(lng, lat, s.lng, s.lat));
    if (distanceM <= maxDistM) hits.push({ station: s, distanceM });
  }
  hits.sort((a, b) => a.distanceM - b.distanceM);
  return hits.slice(0, limit);
}
