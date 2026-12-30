import {
  buildSegment,
  haversineMeters,
  interpolatePolylineAtDist,
  interpolateSegment,
  normalizeSearchText,
  projectPointOntoPolyline,
  toRad,
  type PrecomputedSegment,
} from "@/lib/geo";
import { DAY_SEC, isInServiceWindow, normalizeDaySec } from "@/lib/time";
import type {
  BusLine,
  BusOperator,
  BusStop,
  BusStopArrival,
  BusStopWithLines,
  BusVehicle,
  CompactBusDataset,
  RawLiveBusVehicle,
} from "@/types/bus";

const STOP_DWELL_SEC = 15;
const BUS_AVG_SPEED_MS = 6.2; // ~22 km/h urban average

export interface PrecomputedBusDirection {
  lineId: string;
  direction: 0 | 1;
  headsign: string;
  stops: BusStop[];
  fullPolyline: PrecomputedSegment;
  stopRouteDistM: number[];
  stopIndexById: Map<string, number>;
  segments: PrecomputedSegment[];
  arrivalOffsetsSec: number[];
  totalDurationSec: number;
  serviceWindowSec: [number, number];
  departuresSec: number[] | null;
}

export interface BusLineWithSearch<G extends string = string> {
  line: BusLine<G>;
  normId: string;
  normName: string;
  normTerminals: string;
}

export interface PreviousVehicleSnapshot {
  lat: number;
  lng: number;
  routeDistM?: number;
  direction?: 0 | 1;
  lineId?: string;
}

export interface BusNetwork<G extends string = string> {
  operator: BusOperator;
  lines: BusLine<G>[];
  lineMap: Map<string, BusLine<G>>;
  linesWithSearch: BusLineWithSearch<G>[];
  linesByGroup: Map<G, BusLine<G>[]>;
  allStops: BusStopWithLines[];
  stopMap: Map<string, BusStopWithLines>;
  getDirection: (lineId: string, direction: 0 | 1) => PrecomputedBusDirection | null;
  getLineStopsForDirection: (line: BusLine<G>, direction: 0 | 1) => BusStop[];
  computeSimulatedVehicles: (nowSec: number, visibleLines?: Set<string>) => BusVehicle[];
  mapLiveVehicles: (
    rawVehicles: RawLiveBusVehicle[],
    visibleLines?: Set<string>,
    elapsedSincePollSec?: number,
    prevPositions?: Map<string, PreviousVehicleSnapshot>,
    nowSec?: number,
    nowWallMs?: number
  ) => BusVehicle[];
  computeStopArrivals: (
    stop: BusStopWithLines,
    activeVehicles: BusVehicle[],
    nowSec?: number
  ) => BusStopArrival[];
  getLineBounds: (lineId: string) => [[number, number], [number, number]] | null;
  getVehicleUpcomingStops: (
    vehicle: BusVehicle
  ) => { stopId: string; stopCode: string; stopName: string; etaSec: number }[];
  findNearbyStops: (
    lng: number,
    lat: number,
    maxDistM?: number,
    limit?: number
  ) => { stop: BusStopWithLines; distanceM: number }[];
}

export function getBusLineStopsForDirection<G extends string>(
  line: BusLine<G>,
  direction: 0 | 1
): BusStop[] {
  if (direction === 1) {
    return line.stopsInbound && line.stopsInbound.length > 0
      ? line.stopsInbound
      : [...line.stops].reverse();
  }
  return line.stops;
}

function hydrateDataset<G extends string>(
  raw: CompactBusDataset<G> | BusLine<G>[]
): BusLine<G>[] {
  if (Array.isArray(raw)) {
    return raw;
  }
  const dict = new Map<string, BusStop>();
  for (const s of raw.stops) {
    dict.set(s.id, s);
  }
  return raw.lines.map((cl) => {
    const stops = cl.stopIds
      .map((id) => dict.get(id))
      .filter((s): s is BusStop => Boolean(s));
    const stopsInbound = cl.stopIdsInbound
      ?.map((id) => dict.get(id))
      .filter((s): s is BusStop => Boolean(s));

    const line: BusLine<G> = {
      id: cl.id,
      groupId: cl.groupId,
      name: cl.name,
      color: cl.color,
      textColor: cl.textColor,
      terminals: cl.terminals,
      headwayMin: cl.headwayMin,
      stops,
      shape: cl.shape,
      serviceWindowSec: cl.serviceWindowSec,
      departuresOutSec: cl.departuresOutSec,
      departuresInSec: cl.departuresInSec,
    };
    if (stopsInbound && stopsInbound.length > 0) line.stopsInbound = stopsInbound;
    if (cl.shapeInbound && cl.shapeInbound.length >= 2) {
      line.shapeInbound = cl.shapeInbound;
    }
    return line;
  });
}

function buildDirection<G extends string>(
  operator: BusOperator,
  line: BusLine<G>,
  direction: 0 | 1
): PrecomputedBusDirection | null {
  const stops = getBusLineStopsForDirection(line, direction);
  if (stops.length < 2) return null;

  const rawShape =
    direction === 1
      ? line.shapeInbound && line.shapeInbound.length >= 2
        ? line.shapeInbound
        : [...line.shape].reverse()
      : line.shape;

  const shape: [number, number][] =
    rawShape.length >= 2
      ? rawShape
      : stops.map((s) => [s.lng, s.lat] as [number, number]);

  const fullPolyline = buildSegment(shape);

  // Match stops monotonically along the directional polyline to compute exact route distances
  const matchIndices: number[] = [];
  const stopRouteDistM: number[] = [];
  let cursor = 0;

  for (const st of stops) {
    let bestIdx = cursor;
    let bestDistSq = Infinity;
    const mx = 111_320 * Math.cos(toRad(st.lat));
    const my = 111_320;
    for (let i = cursor; i < shape.length; i++) {
      const dx = (shape[i][0] - st.lng) * mx;
      const dy = (shape[i][1] - st.lat) * my;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
        if (dSq < 4) break;
      }
    }
    matchIndices.push(bestIdx);
    stopRouteDistM.push(fullPolyline.cumDist[bestIdx] ?? 0);
    cursor = bestIdx;
  }

  const stopIndexById = new Map<string, number>();
  stops.forEach((s, idx) => {
    if (!stopIndexById.has(s.id)) stopIndexById.set(s.id, idx);
  });

  const segments: PrecomputedSegment[] = [];
  const arrivalOffsetsSec: number[] = [0];

  for (let i = 0; i < stops.length - 1; i++) {
    const idxA = matchIndices[i];
    const idxB = matchIndices[i + 1];
    const coords =
      idxB > idxA
        ? shape.slice(idxA, idxB + 1)
        : [
            [stops[i].lng, stops[i].lat] as [number, number],
            [stops[i + 1].lng, stops[i + 1].lat] as [number, number],
          ];
    const seg = buildSegment(coords);
    segments.push(seg);
    const travelSec = Math.max(45, Math.round(seg.totalDist / BUS_AVG_SPEED_MS));
    const prevDep = arrivalOffsetsSec[i] + STOP_DWELL_SEC;
    arrivalOffsetsSec.push(prevDep + travelSec);
  }

  const lastArr = arrivalOffsetsSec[arrivalOffsetsSec.length - 1];
  const defaultWindow: [number, number] =
    operator === "unir"
      ? [6 * 3600, 23 * 3600 + 30 * 60]
      : line.groupId === "madrugada"
        ? [1800, 20700]
        : [19800, 90000];

  const departuresSec =
    direction === 0
      ? line.departuresOutSec && line.departuresOutSec.length > 0
        ? line.departuresOutSec
        : null
      : line.departuresInSec && line.departuresInSec.length > 0
        ? line.departuresInSec
        : null;

  return {
    lineId: line.id,
    direction,
    headsign: stops[stops.length - 1].name,
    stops,
    fullPolyline,
    stopRouteDistM,
    stopIndexById,
    segments,
    arrivalOffsetsSec,
    totalDurationSec: lastArr + STOP_DWELL_SEC,
    serviceWindowSec: line.serviceWindowSec ?? defaultWindow,
    departuresSec,
  };
}

function estimateScheduleDelayMin(
  dir: PrecomputedBusDirection,
  headwayMin: number,
  stopIdx: number,
  nowSec: number,
  liveEtaSec: number
): number | undefined {
  const arrOffset = dir.arrivalOffsetsSec[stopIdx];
  if (typeof arrOffset !== "number") return undefined;

  let departures: number[];
  if (dir.departuresSec && dir.departuresSec.length > 0) {
    departures = dir.departuresSec;
  } else {
    const headwaySec = Math.max(300, headwayMin * 60);
    const phase = dir.direction === 1 ? Math.round(headwaySec / 2) : 0;
    const [winStart, winEnd] = dir.serviceWindowSec;
    departures = [];
    for (let dep = phase; dep < DAY_SEC; dep += headwaySec) {
      if (isInServiceWindow(dep, winStart, winEnd)) {
        departures.push(dep);
      }
    }
  }
  if (departures.length === 0) return undefined;

  const liveArrSec = normalizeDaySec(nowSec + liveEtaSec);
  let bestAbs = Infinity;
  let bestSignedDelay = 0;

  for (const dayOffset of [-DAY_SEC, 0, DAY_SEC]) {
    for (let i = 0; i < departures.length; i++) {
      const schedArr = departures[i] + dayOffset + arrOffset;
      const signed = liveArrSec - schedArr;
      const abs = Math.abs(signed);
      if (abs < bestAbs) {
        bestAbs = abs;
        bestSignedDelay = signed;
      }
    }
  }

  // Only surface meaningful delays (≥ 3 min late and ≤ 45 min to avoid wrong-trip matches)
  if (bestSignedDelay >= 180 && bestSignedDelay <= 45 * 60) {
    return Math.round(bestSignedDelay / 60);
  }
  return undefined;
}

export function createBusNetwork<G extends string>(
  operator: BusOperator,
  rawDataset: CompactBusDataset<G> | BusLine<G>[]
): BusNetwork<G> {
  const lines = hydrateDataset(rawDataset);
  const lineMap = new Map<string, BusLine<G>>(lines.map((l) => [l.id, l]));
  const linesWithSearch: BusLineWithSearch<G>[] = lines.map((line) => ({
    line,
    normId: normalizeSearchText(line.id),
    normName: normalizeSearchText(line.name),
    normTerminals: normalizeSearchText(`${line.terminals[0]} ${line.terminals[1]}`),
  }));

  const linesByGroup = new Map<G, BusLine<G>[]>();
  for (const l of lines) {
    let arr = linesByGroup.get(l.groupId);
    if (!arr) {
      arr = [];
      linesByGroup.set(l.groupId, arr);
    }
    arr.push(l);
  }

  // Deduplicated stops strictly by stop_id across both directions
  const allStops: BusStopWithLines[] = (() => {
    const map = new Map<string, BusStopWithLines>();
    for (const line of lines) {
      const dirStops = line.stopsInbound
        ? [...line.stops, ...line.stopsInbound]
        : line.stops;
      for (const stop of dirStops) {
        const existing = map.get(stop.id);
        if (existing) {
          if (!existing.lines.includes(line.id)) existing.lines.push(line.id);
        } else {
          map.set(stop.id, {
            ...stop,
            lines: [line.id],
            normName: normalizeSearchText(stop.name),
            normCode: normalizeSearchText(stop.code),
          });
        }
      }
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pt"));
  })();

  const stopMap = new Map<string, BusStopWithLines>(
    allStops.map((s) => [s.id, s])
  );

  // Lazy per-direction geometry cache
  const directionCache = new Map<string, PrecomputedBusDirection | null>();
  const getDirection = (
    lineId: string,
    direction: 0 | 1
  ): PrecomputedBusDirection | null => {
    const key = `${lineId}|${direction}`;
    if (directionCache.has(key)) return directionCache.get(key) ?? null;
    const line = lineMap.get(lineId);
    if (!line) {
      directionCache.set(key, null);
      return null;
    }
    const built = buildDirection(operator, line, direction);
    directionCache.set(key, built);
    return built;
  };

  const computeSimulatedVehicles = (
    nowSec: number,
    visibleLines?: Set<string>
  ): BusVehicle[] => {
    if (visibleLines && visibleLines.size === 0) return [];
    const targetIds = visibleLines ? [...visibleLines] : lines.map((l) => l.id);
    const nowNorm = normalizeDaySec(nowSec);
    const result: BusVehicle[] = [];

    for (const lineId of targetIds) {
      const line = lineMap.get(lineId);
      if (!line) continue;

      for (const direction of [0, 1] as const) {
        const dir = getDirection(lineId, direction);
        if (!dir || dir.stops.length < 2) continue;

        let departures: number[];
        if (dir.departuresSec && dir.departuresSec.length > 0) {
          departures = dir.departuresSec;
        } else {
          const headwaySec = Math.max(300, line.headwayMin * 60);
          const phase = direction === 1 ? Math.round(headwaySec / 2) : 0;
          const [winStart, winEnd] = dir.serviceWindowSec;
          departures = [];
          for (let dep = phase; dep < DAY_SEC; dep += headwaySec) {
            if (isInServiceWindow(dep, winStart, winEnd)) {
              departures.push(dep);
            }
          }
        }

        const lastIdx = dir.stops.length - 1;
        for (const dayOffset of [-DAY_SEC, 0, DAY_SEC]) {
          for (let dIdx = 0; dIdx < departures.length; dIdx++) {
            const depStart = departures[dIdx] + dayOffset;
            const t = nowNorm - depStart;
            if (t < 0 || t >= dir.totalDurationSec) continue;

            for (let i = 0; i <= lastIdx; i++) {
              const arrI = dir.arrivalOffsetsSec[i];
              const depI = arrI + STOP_DWELL_SEC;

              if (t >= arrI && t <= depI) {
                const st = dir.stops[i];
                const nextIdx = Math.min(i + 1, lastIdx);
                const prevIdx = Math.max(i - 1, 0);
                const nextSt = dir.stops[nextIdx];
                const prevSt = dir.stops[prevIdx];
                const bearing =
                  i < lastIdx
                    ? interpolateSegment(dir.segments[i], 0).bearing
                    : interpolateSegment(dir.segments[i - 1], 1).bearing;

                result.push({
                  id: `sim_${operator}_${dir.lineId}_${direction}_${dIdx}`,
                  operator,
                  fleetId: `${dir.lineId}-${String(dIdx + 1).padStart(2, "0")}`,
                  lineId: dir.lineId,
                  groupId: line.groupId,
                  direction,
                  headsign: dir.headsign,
                  lat: st.lat,
                  lng: st.lng,
                  bearing,
                  status: "stopped",
                  fromStopId: i < lastIdx ? st.id : prevSt.id,
                  fromStopName: i < lastIdx ? st.name : prevSt.name,
                  toStopId: i < lastIdx ? nextSt.id : st.id,
                  toStopName: i < lastIdx ? nextSt.name : st.name,
                  distanceToNextM: 0,
                  etaNextSec: Math.max(0, Math.ceil(depI - t)),
                  segmentProgress: i < lastIdx ? 0 : 1,
                  routeDistM: dir.stopRouteDistM[i],
                  source: "schedule_sim",
                });
                break;
              }

              if (i < lastIdx) {
                const nextArr = dir.arrivalOffsetsSec[i + 1];
                if (t > depI && t < nextArr) {
                  const span = Math.max(1, nextArr - depI);
                  const u = (t - depI) / span;
                  const eased =
                    0.25 * (0.5 - 0.5 * Math.cos(Math.PI * u)) + 0.75 * u;
                  const interp = interpolateSegment(dir.segments[i], eased);
                  const segDist = dir.segments[i].totalDist;
                  const distLeft = Math.max(
                    10,
                    Math.round(segDist * (1 - eased))
                  );
                  const routeDistM =
                    dir.stopRouteDistM[i] + segDist * eased;

                  result.push({
                    id: `sim_${operator}_${dir.lineId}_${direction}_${dIdx}`,
                    operator,
                    fleetId: `${dir.lineId}-${String(dIdx + 1).padStart(2, "0")}`,
                    lineId: dir.lineId,
                    groupId: line.groupId,
                    direction,
                    headsign: dir.headsign,
                    lat: interp.lat,
                    lng: interp.lng,
                    bearing: interp.bearing,
                    status: "moving",
                    fromStopId: dir.stops[i].id,
                    fromStopName: dir.stops[i].name,
                    toStopId: dir.stops[i + 1].id,
                    toStopName: dir.stops[i + 1].name,
                    distanceToNextM: distLeft,
                    etaNextSec: Math.max(1, Math.ceil(nextArr - t)),
                    segmentProgress: u,
                    routeDistM,
                    source: "schedule_sim",
                  });
                  break;
                }
              }
            }
          }
        }
      }
    }

    return result;
  };

  const mapLiveVehicles = (
    rawVehicles: RawLiveBusVehicle[],
    visibleLines?: Set<string>,
    elapsedSincePollSec = 0,
    prevPositions?: Map<string, PreviousVehicleSnapshot>,
    nowSec?: number,
    nowWallMs = Date.now()
  ): BusVehicle[] => {
    if (visibleLines && visibleLines.size === 0) return [];
    const mapped: BusVehicle[] = [];
    // Fallback dead-reckoning bound when observedAt is absent
    const dtSec = Math.max(0, Math.min(3.5, elapsedSincePollSec));

    for (const raw of rawVehicles) {
      if (visibleLines && !visibleLines.has(raw.lineId)) continue;
      const line = lineMap.get(raw.lineId);
      if (!line) continue;

      const dir = getDirection(raw.lineId, raw.direction);
      if (!dir || dir.stops.length < 2) continue;

      const lastIdx = dir.stops.length - 1;
      const maxSpeedMs = operator === "unir" ? 22 : 16.5;
      const moveSpeed =
        raw.speedMs > 0.6 ? Math.min(raw.speedMs, maxSpeedMs) : 0;
      const parsedObserved = raw.observedAt ? Date.parse(raw.observedAt) : NaN;
      const obsAgeSec = Number.isFinite(parsedObserved)
        ? (nowWallMs - parsedObserved) / 1000
        : NaN;

      // Damped GPS latency compensation along the route for moving buses
      let leadDistM = 0;
      if (moveSpeed > 1.2) {
        if (Number.isFinite(obsAgeSec) && obsAgeSec >= 0 && obsAgeSec <= 90) {
          const compSec = Math.min(18, obsAgeSec * 0.72);
          leadDistM = Math.min(220, moveSpeed * compSec);
        } else {
          leadDistM = Math.min(220, moveSpeed * dtSec);
        }
      } else if (dtSec > 0 && moveSpeed > 0) {
        leadDistM = moveSpeed * dtSec;
      }

      const prev = prevPositions?.get(raw.id);
      const sameRoutePrev =
        prev &&
        typeof prev.routeDistM === "number" &&
        (prev.lineId === undefined || prev.lineId === raw.lineId) &&
        (prev.direction === undefined || prev.direction === raw.direction)
          ? prev
          : undefined;

      // Snap GPS position onto directional polyline with local window & heading awareness
      const proj = projectPointOntoPolyline(
        dir.fullPolyline,
        raw.lng,
        raw.lat,
        sameRoutePrev
          ? {
              hintDistM: sameRoutePrev.routeDistM,
              maxBackM: 40,
              maxForwardM: 450,
              headingDeg: raw.speedMs > 0.8 ? raw.bearing : undefined,
            }
          : raw.speedMs > 0.8
            ? { headingDeg: raw.bearing }
            : undefined
      );

      let lat = raw.lat;
      let lng = raw.lng;
      let bearing = raw.bearing;
      let routeDistM = proj.distM;

      if (proj.crossTrackM <= 180) {
        let baseDistM = proj.distM;
        // Monotonic snap-to-route: prevent small GPS jitter (< 120m) from pulling vehicle backward
        if (
          sameRoutePrev &&
          typeof sameRoutePrev.routeDistM === "number" &&
          proj.crossTrackM <= 120 &&
          baseDistM < sameRoutePrev.routeDistM &&
          sameRoutePrev.routeDistM - baseDistM < 120
        ) {
          baseDistM = sameRoutePrev.routeDistM;
        }
        const advDist = Math.min(
          dir.fullPolyline.totalDist,
          baseDistM + leadDistM
        );
        const snapped = interpolatePolylineAtDist(dir.fullPolyline, advDist);
        lat = snapped.lat;
        lng = snapped.lng;
        bearing = snapped.bearing;
        routeDistM = advDist;
      } else if (leadDistM > 0) {
        // Off-route fallback: short straight dead-reckoning capped at 3.5s
        const distAdv = Math.min(leadDistM, moveSpeed * dtSec);
        if (distAdv > 0) {
          const rad = toRad(raw.bearing);
          lat += (Math.cos(rad) * distAdv) / 111_320;
          lng +=
            (Math.sin(rad) * distAdv) / (111_320 * Math.cos(toRad(raw.lat)));
        }
      }

      // Smooth blend from previous validated position during the first 1.5s after a poll
      if (prev && dtSec < 1.5) {
        const driftM = haversineMeters(prev.lng, prev.lat, lng, lat);
        if (driftM < 350) {
          const u = dtSec / 1.5;
          const ease = 1 - (1 - u) ** 3;
          lat = prev.lat + (lat - prev.lat) * ease;
          lng = prev.lng + (lng - prev.lng) * ease;
        }
      }

      // Determine true fromIdx / toIdx along stopRouteDistM
      let fromIdx = 0;
      for (let i = 0; i < lastIdx; i++) {
        if (dir.stopRouteDistM[i] <= routeDistM) {
          fromIdx = i;
        } else {
          break;
        }
      }
      const toIdx = Math.min(fromIdx + 1, lastIdx);
      const segStartDist = dir.stopRouteDistM[fromIdx];
      const segEndDist = dir.stopRouteDistM[toIdx];
      const segSpan = Math.max(1, segEndDist - segStartDist);
      const segProgress = Math.max(
        0,
        Math.min(1, (routeDistM - segStartDist) / segSpan)
      );

      const distToFrom = haversineMeters(
        lng,
        lat,
        dir.stops[fromIdx].lng,
        dir.stops[fromIdx].lat
      );
      const distToTo = Math.max(0, segEndDist - routeDistM);
      const isStopped =
        raw.speedMs <= 0.4 && (distToFrom < 90 || distToTo < 70);

      const speedEst = Math.max(raw.speedMs, BUS_AVG_SPEED_MS);
      const etaSec = isStopped
        ? 10
        : Math.max(5, Math.round(distToTo / speedEst));

      const delayMin =
        nowSec !== undefined
          ? estimateScheduleDelayMin(dir, line.headwayMin, toIdx, nowSec, etaSec)
          : undefined;

      mapped.push({
        id: raw.id,
        operator,
        fleetId: raw.fleetId,
        lineId: raw.lineId,
        groupId: line.groupId,
        direction: raw.direction,
        headsign: dir.headsign,
        lat,
        lng,
        bearing,
        status: isStopped ? "stopped" : "moving",
        fromStopId: dir.stops[fromIdx].id,
        fromStopName: dir.stops[fromIdx].name,
        toStopId: dir.stops[toIdx].id,
        toStopName: dir.stops[toIdx].name,
        distanceToNextM: isStopped ? 0 : Math.round(distToTo),
        etaNextSec: etaSec,
        segmentProgress: isStopped
          ? distToTo < distToFrom
            ? 1
            : 0
          : segProgress,
        routeDistM,
        source: "live_gps",
        observedAtMs: Number.isNaN(parsedObserved) ? undefined : parsedObserved,
        delayMin,
      });
    }

    return mapped;
  };

  const computeStopArrivals = (
    stop: BusStopWithLines,
    activeVehicles: BusVehicle[],
    nowSec?: number
  ): BusStopArrival[] => {
    const arrivals: BusStopArrival[] = [];

    for (const v of activeVehicles) {
      if (!stop.lines.includes(v.lineId)) continue;
      const dir = getDirection(v.lineId, v.direction);
      if (!dir) continue;

      // Directional match: ignore buses serving the opposite direction
      const stopIdx = dir.stopIndexById.get(stop.id);
      if (stopIdx === undefined) continue;

      const targetDistM = dir.stopRouteDistM[stopIdx];
      const busDistM =
        typeof v.routeDistM === "number"
          ? v.routeDistM
          : projectPointOntoPolyline(dir.fullPolyline, v.lng, v.lat).distM;

      // Discard buses that have already passed this stop (65m tolerance for GPS jitter)
      if (busDistM > targetDistM + 65) continue;

      const distAlongRoute = Math.max(0, Math.round(targetDistM - busDistM));
      const directDist = Math.round(
        haversineMeters(v.lng, v.lat, stop.lng, stop.lat)
      );
      const isAtStop =
        (v.status === "stopped" && directDist < 110) || distAlongRoute < 45;

      // Estimate remaining ETA using route distance at urban Porto avg (~21 km/h = 5.8 m/s)
      const etaSec = isAtStop ? 0 : Math.max(20, Math.round(distAlongRoute / 5.8));
      // Limit stop arrivals window to 59 minutes max
      if (etaSec > 59 * 60) continue;
      let etaLabel: string;
      if (isAtStop) {
        etaLabel = "Na paragem";
      } else if (etaSec < 60) {
        etaLabel = "A chegar";
      } else {
        etaLabel = `${Math.round(etaSec / 60)} min`;
      }

      const line = lineMap.get(v.lineId);
      const isLive = v.source === "live_gps";
      const delayMin =
        isLive && line && nowSec !== undefined
          ? estimateScheduleDelayMin(dir, line.headwayMin, stopIdx, nowSec, etaSec) ??
            v.delayMin
          : isLive
            ? v.delayMin
            : undefined;

      arrivals.push({
        vehicle: v,
        distanceM: isAtStop ? 0 : distAlongRoute,
        etaSec,
        etaLabel,
        isLive,
        delayMin,
      });
    }

    arrivals.sort((a, b) => a.etaSec - b.etaSec);
    return arrivals;
  };

  const getLineBounds = (
    lineId: string
  ): [[number, number], [number, number]] | null => {
    const line = lineMap.get(lineId);
    if (!line) return null;
    const allCoords = line.shapeInbound
      ? [...line.shape, ...line.shapeInbound]
      : line.shape;
    if (allCoords.length === 0) return null;

    let minLng = Infinity;
    let minLat = Infinity;
    let maxLng = -Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of allCoords) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    return [
      [minLng, minLat],
      [maxLng, maxLat],
    ];
  };

  const getVehicleUpcomingStops = (
    vehicle: BusVehicle
  ): { stopId: string; stopCode: string; stopName: string; etaSec: number }[] => {
    const dir = getDirection(vehicle.lineId, vehicle.direction);
    if (!dir || dir.stops.length === 0) return [];

    let toIdx = dir.stopIndexById.get(vehicle.toStopId) ?? -1;
    if (toIdx < 0) {
      toIdx = dir.stops.findIndex((s) => s.name === vehicle.toStopName);
    }
    if (toIdx < 0) {
      let bestDist = Infinity;
      for (let i = 0; i < dir.stops.length; i++) {
        const d = haversineMeters(
          vehicle.lng,
          vehicle.lat,
          dir.stops[i].lng,
          dir.stops[i].lat
        );
        if (d < bestDist) {
          bestDist = d;
          toIdx = i;
        }
      }
    }
    if (toIdx < 0) return [];

    const baseArrOffset = dir.arrivalOffsetsSec[toIdx] ?? 0;
    const results: {
      stopId: string;
      stopCode: string;
      stopName: string;
      etaSec: number;
    }[] = [];

    for (let i = toIdx; i < dir.stops.length; i++) {
      const st = dir.stops[i];
      const deltaSec = Math.max(
        0,
        (dir.arrivalOffsetsSec[i] ?? baseArrOffset) - baseArrOffset
      );
      const etaSec =
        i === toIdx
          ? vehicle.status === "stopped"
            ? 0
            : vehicle.etaNextSec
          : (vehicle.status === "stopped" ? 0 : vehicle.etaNextSec) + deltaSec;
      results.push({
        stopId: st.id,
        stopCode: st.code,
        stopName: st.name,
        etaSec: Math.round(etaSec),
      });
    }

    return results;
  };

  const findNearbyStops = (
    lng: number,
    lat: number,
    maxDistM = 180,
    limit = 4
  ): { stop: BusStopWithLines; distanceM: number }[] => {
    const latPad = maxDistM / 111_000;
    const lngPad =
      maxDistM / (111_000 * Math.max(0.2, Math.cos(toRad(lat))));
    const hits: { stop: BusStopWithLines; distanceM: number }[] = [];

    for (const s of allStops) {
      if (Math.abs(s.lat - lat) > latPad || Math.abs(s.lng - lng) > lngPad) {
        continue;
      }
      const distanceM = Math.round(haversineMeters(lng, lat, s.lng, s.lat));
      if (distanceM <= maxDistM) {
        hits.push({ stop: s, distanceM });
      }
    }

    hits.sort((a, b) => a.distanceM - b.distanceM);
    return hits.slice(0, limit);
  };

  return {
    operator,
    lines,
    lineMap,
    linesWithSearch,
    linesByGroup,
    allStops,
    stopMap,
    getDirection,
    getLineStopsForDirection: getBusLineStopsForDirection,
    computeSimulatedVehicles,
    mapLiveVehicles,
    computeStopArrivals,
    getLineBounds,
    getVehicleUpcomingStops,
    findNearbyStops,
  };
}
