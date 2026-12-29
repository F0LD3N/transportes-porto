import stcpLinesRaw from "@/data/stcp-lines.json";
import type {
  RawLiveStcpVehicle,
  StcpLine,
  StcpStopWithLines,
  StcpVehicle,
} from "@/types/stcp";

export const stcpLines: StcpLine[] = stcpLinesRaw as StcpLine[];

export const stcpLineMap = new Map<string, StcpLine>(
  stcpLines.map((l) => [l.id, l])
);

const EARTH_RADIUS_M = 6371000;
const DAY_SEC = 86400;
const STOP_DWELL_SEC = 15;
const BUS_AVG_SPEED_MS = 6.2; // ~22 km/h urban average

function toRad(d: number): number {
  return (d * Math.PI) / 180;
}
function toDeg(r: number): number {
  return (r * 180) / Math.PI;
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

export function getLineStopsForDirection(
  line: StcpLine,
  direction: 0 | 1
): StcpLine["stops"] {
  if (direction === 1) {
    return line.stopsInbound && line.stopsInbound.length > 0
      ? line.stopsInbound
      : [...line.stops].reverse();
  }
  return line.stops;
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
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

interface PrecomputedSeg {
  coords: [number, number][];
  cumDist: number[];
  totalDist: number;
}

interface PrecomputedStcpDirection {
  lineId: string;
  direction: 0 | 1;
  headsign: string;
  stops: StcpLine["stops"];
  segments: PrecomputedSeg[];
  arrivalOffsetsSec: number[];
  totalDurationSec: number;
}

function buildSegment(coords: [number, number][]): PrecomputedSeg {
  const cumDist = [0];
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

function precomputeDirection(
  line: StcpLine,
  direction: 0 | 1
): PrecomputedStcpDirection {
  const stops = getLineStopsForDirection(line, direction);
  const shape =
    direction === 1
      ? line.shapeInbound && line.shapeInbound.length >= 2
        ? line.shapeInbound
        : [...line.shape].reverse()
      : line.shape;

  const matchIndices: number[] = [];
  let cursor = 0;
  for (const st of stops) {
    let bestIdx = cursor;
    let bestDist = Infinity;
    for (let i = cursor; i < shape.length; i++) {
      const d = haversineMeters(shape[i][0], shape[i][1], st.lng, st.lat);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
        if (d < 2) break;
      }
    }
    matchIndices.push(bestIdx);
    cursor = bestIdx;
  }

  const segments: PrecomputedSeg[] = [];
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
    const travelSec = Math.max(55, Math.round(seg.totalDist / BUS_AVG_SPEED_MS));
    const prevDep = arrivalOffsetsSec[i] + STOP_DWELL_SEC;
    arrivalOffsetsSec.push(prevDep + travelSec);
  }

  const lastArr = arrivalOffsetsSec[arrivalOffsetsSec.length - 1];
  return {
    lineId: line.id,
    direction,
    headsign: stops[stops.length - 1].name,
    stops,
    segments,
    arrivalOffsetsSec,
    totalDurationSec: lastArr + STOP_DWELL_SEC,
  };
}

const precomputedDirections: PrecomputedStcpDirection[] = [];
for (const line of stcpLines) {
  precomputedDirections.push(precomputeDirection(line, 0));
  precomputedDirections.push(precomputeDirection(line, 1));
}

// Deduplicated stops across all STCP lines (strictly by stop_id, both directions)
export const allStcpStops: StcpStopWithLines[] = (() => {
  const map = new Map<string, StcpStopWithLines>();
  for (const line of stcpLines) {
    const directionalStops = line.stopsInbound
      ? [...line.stops, ...line.stopsInbound]
      : line.stops;
    for (const stop of directionalStops) {
      const existing = map.get(stop.id);
      if (existing) {
        if (!existing.lines.includes(line.id)) existing.lines.push(line.id);
      } else {
        map.set(stop.id, { ...stop, lines: [line.id] });
      }
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pt"));
})();

export const stcpStopMap = new Map<string, StcpStopWithLines>(
  allStcpStops.map((s) => [s.id, s])
);

function interpolateSegment(
  seg: PrecomputedSeg,
  fraction: number
): { lng: number; lat: number; bearing: number } {
  const clamped = Math.max(0, Math.min(1, fraction));
  const { coords, cumDist, totalDist } = seg;
  if (coords.length < 2 || totalDist <= 0.1) {
    return { lng: coords[0][0], lat: coords[0][1], bearing: 0 };
  }
  const target = clamped * totalDist;
  for (let i = 1; i < coords.length; i++) {
    if (cumDist[i] >= target || i === coords.length - 1) {
      const prevD = cumDist[i - 1];
      const segD = Math.max(0.001, cumDist[i] - prevD);
      const t = Math.max(0, Math.min(1, (target - prevD) / segD));
      const [lng1, lat1] = coords[i - 1];
      const [lng2, lat2] = coords[i];
      return {
        lng: lng1 + (lng2 - lng1) * t,
        lat: lat1 + (lat2 - lat1) * t,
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

export function computeSimulatedStcpVehicles(
  nowSec: number,
  visibleLines?: Set<string>
): StcpVehicle[] {
  const nowNorm = ((nowSec % DAY_SEC) + DAY_SEC) % DAY_SEC;
  const result: StcpVehicle[] = [];

  for (const dir of precomputedDirections) {
    if (visibleLines && !visibleLines.has(dir.lineId)) continue;
    const line = stcpLineMap.get(dir.lineId);
    if (!line) continue;

    const headwaySec = line.headwayMin * 60;
    const phase = dir.direction === 1 ? Math.round(headwaySec / 2) : 0;

    for (const dayOffset of [-DAY_SEC, 0, DAY_SEC]) {
      let tripIdx = 0;
      for (let dep = phase; dep < DAY_SEC; dep += headwaySec) {
        const t = nowNorm - (dep + dayOffset);
        tripIdx += 1;
        if (t < 0 || t >= dir.totalDurationSec) continue;

        const lastIdx = dir.stops.length - 1;
        for (let i = 0; i <= lastIdx; i++) {
          const arrI = dir.arrivalOffsetsSec[i];
          const depI = arrI + STOP_DWELL_SEC;

          if (t >= arrI && t <= depI) {
            const st = dir.stops[i];
            const nextSt = dir.stops[Math.min(i + 1, lastIdx)];
            const prevSt = dir.stops[Math.max(i - 1, 0)];
            const bearing =
              i < lastIdx
                ? interpolateSegment(dir.segments[i], 0).bearing
                : interpolateSegment(dir.segments[i - 1], 1).bearing;

            result.push({
              id: `sim_${dir.lineId}_${dir.direction}_${tripIdx}`,
              fleetId: `${dir.lineId}-${String(tripIdx).padStart(2, "0")}`,
              lineId: dir.lineId,
              groupId: line.groupId,
              direction: dir.direction,
              headsign: dir.headsign,
              lat: st.lat,
              lng: st.lng,
              bearing,
              status: "stopped",
              fromStopName: i < lastIdx ? st.name : prevSt.name,
              toStopName: i < lastIdx ? nextSt.name : st.name,
              distanceToNextM: 0,
              etaNextSec: Math.max(0, Math.ceil(depI - t)),
              segmentProgress: i < lastIdx ? 0 : 1,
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
              const distLeft = Math.max(
                10,
                Math.round(dir.segments[i].totalDist * (1 - eased))
              );

              result.push({
                id: `sim_${dir.lineId}_${dir.direction}_${tripIdx}`,
                fleetId: `${dir.lineId}-${String(tripIdx).padStart(2, "0")}`,
                lineId: dir.lineId,
                groupId: line.groupId,
                direction: dir.direction,
                headsign: dir.headsign,
                lat: interp.lat,
                lng: interp.lng,
                bearing: interp.bearing,
                status: "moving",
                fromStopName: dir.stops[i].name,
                toStopName: dir.stops[i + 1].name,
                distanceToNextM: distLeft,
                etaNextSec: Math.max(1, Math.ceil(nextArr - t)),
                segmentProgress: u,
                source: "schedule_sim",
              });
              break;
            }
          }
        }
      }
    }
  }

  return result;
}

export interface StcpStopArrival {
  vehicle: StcpVehicle;
  distanceM: number;
  etaSec: number;
  etaLabel: string;
  isLive: boolean;
}

export function computeStcpStopArrivals(
  stop: StcpStopWithLines,
  activeVehicles: StcpVehicle[]
): StcpStopArrival[] {
  const candidates = activeVehicles.filter((v) =>
    stop.lines.includes(v.lineId)
  );

  const arrivals: StcpStopArrival[] = candidates.map((v) => {
    const dist = Math.round(
      haversineMeters(v.lng, v.lat, stop.lng, stop.lat)
    );
    const isAtStop = v.status === "stopped" && dist < 110;
    // Urban Porto bus average ~21 km/h (5.8 m/s) when estimating stop arrival
    const etaSec = isAtStop ? 0 : Math.max(20, Math.round(dist / 5.8));
    let etaLabel: string;
    if (isAtStop) {
      etaLabel = "Na paragem";
    } else if (etaSec < 60) {
      etaLabel = "A chegar";
    } else {
      etaLabel = `${Math.round(etaSec / 60)} min`;
    }
    return {
      vehicle: v,
      distanceM: isAtStop ? 0 : dist,
      etaSec,
      etaLabel,
      isLive: v.source === "live_gps",
    };
  });

  arrivals.sort((a, b) => a.etaSec - b.etaSec);
  return arrivals;
}

export function mapLiveStcpVehicles(
  rawVehicles: RawLiveStcpVehicle[],
  visibleLines?: Set<string>,
  elapsedSincePollSec = 0
): StcpVehicle[] {
  const mapped: StcpVehicle[] = [];
  const dtSec = Math.max(0, Math.min(12, elapsedSincePollSec));

  for (const raw of rawVehicles) {
    if (visibleLines && !visibleLines.has(raw.lineId)) continue;
    const line = stcpLineMap.get(raw.lineId);
    if (!line) continue;

    const dir = precomputedDirections.find(
      (d) => d.lineId === raw.lineId && d.direction === raw.direction
    );
    if (!dir || dir.stops.length < 2) continue;

    // Smooth continuous dead-reckoning starting at 0s on every 10s API poll
    let lat = raw.lat;
    let lng = raw.lng;
    const moveSpeed = raw.speedMs > 0.4 ? Math.min(raw.speedMs, 11.5) : 0;
    if (dtSec > 0 && moveSpeed > 0) {
      const distAdv = moveSpeed * dtSec;
      const rad = toRad(raw.bearing);
      const dLat = (Math.cos(rad) * distAdv) / 111320;
      const dLng =
        (Math.sin(rad) * distAdv) / (111320 * Math.cos(toRad(raw.lat)));
      lat += dLat;
      lng += dLng;
    }

    // Infer closest stop along the route
    let bestStopIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < dir.stops.length; i++) {
      const d = haversineMeters(lng, lat, dir.stops[i].lng, dir.stops[i].lat);
      if (d < bestDist) {
        bestDist = d;
        bestStopIdx = i;
      }
    }

    const lastIdx = dir.stops.length - 1;
    const isStopped = raw.speedMs <= 0.4 && bestDist < 120;
    const fromIdx = Math.min(bestStopIdx, Math.max(0, lastIdx - 1));
    const toIdx = Math.min(fromIdx + 1, lastIdx);

    const distToNext = haversineMeters(
      lng,
      lat,
      dir.stops[toIdx].lng,
      dir.stops[toIdx].lat
    );
    const speedEst = Math.max(raw.speedMs, BUS_AVG_SPEED_MS);
    const etaSec = isStopped ? 10 : Math.max(5, Math.round(distToNext / speedEst));

    mapped.push({
      id: raw.id,
      fleetId: raw.fleetId,
      lineId: raw.lineId,
      groupId: line.groupId,
      direction: raw.direction,
      headsign: dir.headsign,
      lat,
      lng,
      bearing: raw.bearing,
      status: isStopped ? "stopped" : "moving",
      fromStopName: dir.stops[fromIdx].name,
      toStopName: dir.stops[toIdx].name,
      distanceToNextM: isStopped ? 0 : Math.round(distToNext),
      etaNextSec: etaSec,
      segmentProgress: isStopped ? 0 : 0.5,
      source: "live_gps",
    });
  }

  return mapped;
}

export function getStcpLineBounds(
  lineId: string
): [[number, number], [number, number]] | null {
  const line = stcpLineMap.get(lineId);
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
}

export function getStcpVehicleUpcomingStops(
  vehicle: StcpVehicle
): { stopId: string; stopCode: string; stopName: string; etaSec: number }[] {
  const dir = precomputedDirections.find(
    (d) => d.lineId === vehicle.lineId && d.direction === vehicle.direction
  );
  if (!dir || dir.stops.length === 0) return [];

  let toIdx = dir.stops.findIndex((s) => s.name === vehicle.toStopName);
  if (toIdx < 0) {
    // Fallback to nearest stop along direction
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
}
