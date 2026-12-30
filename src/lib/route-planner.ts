import type { BusNetwork } from "@/lib/bus-engine";
import { cpLines, cpStationMap, cpStations, getCpUpcomingDepartures } from "@/lib/cp-engine";
import { haversineMeters, normalizeSearchText } from "@/lib/geo";
import {
  getUpcomingDepartures,
  lines as metroLines,
  stationMap as metroStationMap,
  stations as metroStations,
} from "@/lib/metro-engine";
import { formatClockShort } from "@/lib/time";
import type { TransitMode } from "@/types/bus";
import type { CpLineId } from "@/types/cp";
import type { LineId } from "@/types/metro";
import type { StcpGroupId } from "@/types/stcp";
import type { UnirGroupId } from "@/types/unir";

export type StcpPlannerNetwork = BusNetwork<StcpGroupId>;
export type UnirPlannerNetwork = BusNetwork<UnirGroupId>;

export interface PlannerStop {
  key: string;
  mode: TransitMode;
  id: string;
  name: string;
  code?: string;
  lat: number;
  lng: number;
  lines: string[];
  normName: string;
  normCode: string;
}

export interface RouteSegmentLeg {
  mode: TransitMode;
  lineId: string;
  lineLabel: string;
  lineName: string;
  color: string;
  textColor: string;
  fromStop: PlannerStop;
  toStop: PlannerStop;
  stopCount: number;
  durationMin: number;
  pathCoords: [number, number][];
}

export interface PlannedJourney {
  id: string;
  originStop: PlannerStop;
  destinationStop: PlannerStop;
  totalMinutes: number;
  transfers: number;
  walkMeters: number;
  walkAccessM: number;
  transferWalkM: number;
  walkEgressM: number;
  nextDepartureSec?: number;
  nextDepartureClock?: string;
  estimatedArrivalClock?: string;
  legs: RouteSegmentLeg[];
}

interface LineSequence {
  mode: TransitMode;
  lineId: string;
  lineLabel: string;
  lineName: string;
  color: string;
  textColor: string;
  stops: PlannerStop[];
  cumulativeSec: number[];
  shape: [number, number][];
}

const MAX_ACCESS_WALK_M = 300;
const MAX_TRANSFER_WALK_M = 320;
const WALK_SPEED_MS = 1.25; // ~4.5 km/h
const TRANSFER_WAIT_SEC = 4 * 60;
const GRID_LAT_STEP = 0.0032; // ~355m
const GRID_LNG_STEP = 0.0042; // ~350m at Porto latitude

function makeStopKey(mode: TransitMode, id: string): string {
  return `${mode}:${id}`;
}

function gridKey(lat: number, lng: number): string {
  return `${Math.floor(lat / GRID_LAT_STEP)}:${Math.floor(lng / GRID_LNG_STEP)}`;
}

function walkMinutes(distM: number): number {
  if (distM < 30) return 0;
  return Math.max(1, Math.round(distM / WALK_SPEED_MS / 60));
}

export function buildPlannerStops(
  stcpNetwork: StcpPlannerNetwork | null,
  unirNetwork: UnirPlannerNetwork | null
): PlannerStop[] {
  const result: PlannerStop[] = [];

  for (const st of metroStations) {
    result.push({
      key: makeStopKey("metro", st.id),
      mode: "metro",
      id: st.id,
      name: st.name,
      lat: st.lat,
      lng: st.lng,
      lines: st.lines,
      normName: normalizeSearchText(st.name),
      normCode: "",
    });
  }

  for (const st of cpStations) {
    result.push({
      key: makeStopKey("cp", st.id),
      mode: "cp",
      id: st.id,
      name: st.name,
      lat: st.lat,
      lng: st.lng,
      lines: st.lines,
      normName: normalizeSearchText(st.name),
      normCode: "",
    });
  }

  if (stcpNetwork) {
    for (const st of stcpNetwork.allStops) {
      result.push({
        key: makeStopKey("stcp", st.id),
        mode: "stcp",
        id: st.id,
        name: st.name,
        code: st.code,
        lat: st.lat,
        lng: st.lng,
        lines: st.lines,
        normName: normalizeSearchText(st.name),
        normCode: normalizeSearchText(st.code),
      });
    }
  }

  if (unirNetwork) {
    for (const st of unirNetwork.allStops) {
      result.push({
        key: makeStopKey("unir", st.id),
        mode: "unir",
        id: st.id,
        name: st.name,
        code: st.code,
        lat: st.lat,
        lng: st.lng,
        lines: st.lines,
        normName: normalizeSearchText(st.name),
        normCode: normalizeSearchText(st.code),
      });
    }
  }

  return result;
}

export function searchPlannerStops(
  stops: PlannerStop[],
  query: string,
  limit = 12
): PlannerStop[] {
  const q = normalizeSearchText(query);
  if (!q) {
    return stops
      .filter((s) => s.mode === "metro" || s.mode === "cp")
      .sort((a, b) => b.lines.length - a.lines.length || a.name.localeCompare(b.name, "pt"))
      .slice(0, limit);
  }

  const modeBonus: Record<TransitMode, number> = {
    metro: 3,
    cp: 2,
    stcp: 1,
    unir: 0,
  };

  const scored: { stop: PlannerStop; score: number }[] = [];
  for (const stop of stops) {
    let score = -1;
    if (stop.normCode && stop.normCode === q) score = 100;
    else if (stop.normName === q) score = 95;
    else if (stop.normName.startsWith(q)) score = 75;
    else if (stop.normCode && stop.normCode.startsWith(q)) score = 70;
    else if (stop.normName.includes(q)) score = 45;
    else if (stop.normCode && stop.normCode.includes(q)) score = 35;
    if (score >= 0) {
      scored.push({
        stop,
        score: score + modeBonus[stop.mode] + Math.min(stop.lines.length, 6) * 0.5,
      });
    }
  }

  scored.sort(
    (a, b) => b.score - a.score || a.stop.name.localeCompare(b.stop.name, "pt")
  );
  return scored.slice(0, limit).map((s) => s.stop);
}

function sliceShapeBetweenStops(
  shape: [number, number][],
  fromStop: PlannerStop,
  toStop: PlannerStop,
  fallbackStops: PlannerStop[]
): [number, number][] {
  if (shape.length >= 2) {
    let fromIdx = 0;
    let bestFrom = Infinity;
    for (let i = 0; i < shape.length; i++) {
      const d = haversineMeters(shape[i][0], shape[i][1], fromStop.lng, fromStop.lat);
      if (d < bestFrom) {
        bestFrom = d;
        fromIdx = i;
      }
    }
    let toIdx = fromIdx;
    let bestTo = Infinity;
    for (let i = fromIdx; i < shape.length; i++) {
      const d = haversineMeters(shape[i][0], shape[i][1], toStop.lng, toStop.lat);
      if (d < bestTo) {
        bestTo = d;
        toIdx = i;
      }
    }
    if (toIdx > fromIdx && bestFrom < 450 && bestTo < 450) {
      return [
        [fromStop.lng, fromStop.lat],
        ...shape.slice(fromIdx + 1, toIdx),
        [toStop.lng, toStop.lat],
      ];
    }
  }
  return fallbackStops.map((s) => [s.lng, s.lat]);
}

function buildLineSequences(
  stopMap: Map<string, PlannerStop>,
  stcpNetwork: StcpPlannerNetwork | null,
  unirNetwork: UnirPlannerNetwork | null
): LineSequence[] {
  const sequences: LineSequence[] = [];

  for (const line of metroLines) {
    const forwardStops = line.stationIds
      .map((id) => stopMap.get(makeStopKey("metro", id)))
      .filter((s): s is PlannerStop => Boolean(s));
    if (forwardStops.length < 2) continue;

    const dirPairs: { stops: PlannerStop[]; shape: [number, number][] }[] = [
      { stops: forwardStops, shape: line.shape },
      { stops: [...forwardStops].reverse(), shape: [...line.shape].reverse() },
    ];
    for (const { stops: dirStops, shape } of dirPairs) {
      const cumulativeSec = [0];
      for (let i = 1; i < dirStops.length; i++) {
        cumulativeSec.push(cumulativeSec[i - 1] + 125);
      }
      sequences.push({
        mode: "metro",
        lineId: line.id,
        lineLabel: line.shortName,
        lineName: line.name,
        color: line.color,
        textColor: line.textColor,
        stops: dirStops,
        cumulativeSec,
        shape,
      });
    }
  }

  for (const line of cpLines) {
    const forwardStops = line.stationIds
      .map((id) => stopMap.get(makeStopKey("cp", id)))
      .filter((s): s is PlannerStop => Boolean(s));
    if (forwardStops.length < 2) continue;

    const dirPairs: { stops: PlannerStop[]; shape: [number, number][] }[] = [
      { stops: forwardStops, shape: line.shape },
      { stops: [...forwardStops].reverse(), shape: [...line.shape].reverse() },
    ];
    for (const { stops: dirStops, shape } of dirPairs) {
      const cumulativeSec = [0];
      for (let i = 1; i < dirStops.length; i++) {
        const d = haversineMeters(
          dirStops[i - 1].lng,
          dirStops[i - 1].lat,
          dirStops[i].lng,
          dirStops[i].lat
        );
        cumulativeSec.push(cumulativeSec[i - 1] + Math.max(90, Math.round(d / 12.5)));
      }
      sequences.push({
        mode: "cp",
        lineId: line.id,
        lineLabel: line.shortName,
        lineName: line.name,
        color: line.color,
        textColor: line.textColor,
        stops: dirStops,
        cumulativeSec,
        shape,
      });
    }
  }

  const pushBusNetwork = <G extends string>(net: BusNetwork<G> | null, mode: "stcp" | "unir") => {
    if (!net) return;
    for (const line of net.lines) {
      for (const direction of [0, 1] as const) {
        const dir = net.getDirection(line.id, direction);
        if (!dir || dir.stops.length < 2) continue;
        const stops: PlannerStop[] = [];
        const cumulativeSec: number[] = [];
        for (let i = 0; i < dir.stops.length; i++) {
          const ps = stopMap.get(makeStopKey(mode, dir.stops[i].id));
          if (!ps) continue;
          stops.push(ps);
          cumulativeSec.push(dir.arrivalOffsetsSec[i] ?? i * 105);
        }
        if (stops.length < 2) continue;
        sequences.push({
          mode,
          lineId: line.id,
          lineLabel: line.id,
          lineName: `${mode === "unir" ? "UNIR" : "STCP"} ${line.id}`,
          color: line.color,
          textColor: line.textColor,
          stops,
          cumulativeSec,
          shape: dir.fullPolyline.coords,
        });
      }
    }
  };

  pushBusNetwork(stcpNetwork, "stcp");
  pushBusNetwork(unirNetwork, "unir");

  return sequences;
}

function findNearbyStopDistances(
  stops: PlannerStop[],
  target: PlannerStop,
  maxDistM: number
): Map<string, number> {
  const map = new Map<string, number>();
  map.set(target.key, 0);
  for (const s of stops) {
    if (s.key === target.key) continue;
    if (Math.abs(s.lat - target.lat) > 0.004 || Math.abs(s.lng - target.lng) > 0.005) {
      continue;
    }
    const d = haversineMeters(target.lng, target.lat, s.lng, s.lat);
    if (d <= maxDistM) {
      map.set(s.key, d);
    }
  }
  return map;
}

export function planJourney(
  origin: PlannerStop,
  destination: PlannerStop,
  stcpNetwork: StcpPlannerNetwork | null,
  unirNetwork: UnirPlannerNetwork | null,
  simClockSec?: number | null
): PlannedJourney[] {
  if (origin.key === destination.key) return [];

  const allStops = buildPlannerStops(stcpNetwork, unirNetwork);
  const stopMap = new Map<string, PlannerStop>(allStops.map((s) => [s.key, s]));
  // Ensure provided origin/destination exist even if lazy net changed
  if (!stopMap.has(origin.key)) stopMap.set(origin.key, origin);
  if (!stopMap.has(destination.key)) stopMap.set(destination.key, destination);

  const originWalkMap = findNearbyStopDistances(allStops, origin, MAX_ACCESS_WALK_M);
  const destWalkMap = findNearbyStopDistances(allStops, destination, MAX_ACCESS_WALK_M);

  const sequences = buildLineSequences(stopMap, stcpNetwork, unirNetwork);

  const results: PlannedJourney[] = [];

  // 1. Direct (0-transfer) routes
  for (const seq of sequences) {
    let bestOriginIdx = -1;
    let bestOriginWalk = Infinity;
    let bestDestIdx = -1;
    let bestDestWalk = Infinity;

    for (let i = 0; i < seq.stops.length; i++) {
      const key = seq.stops[i].key;
      const oWalk = originWalkMap.get(key);
      if (oWalk !== undefined && oWalk < bestOriginWalk) {
        bestOriginWalk = oWalk;
        bestOriginIdx = i;
      }
    }
    if (bestOriginIdx < 0) continue;

    for (let j = bestOriginIdx + 1; j < seq.stops.length; j++) {
      const key = seq.stops[j].key;
      const dWalk = destWalkMap.get(key);
      if (dWalk !== undefined && dWalk < bestDestWalk) {
        bestDestWalk = dWalk;
        bestDestIdx = j;
      }
    }
    if (bestDestIdx < 0) continue;

    const rideSec = Math.max(
      60,
      seq.cumulativeSec[bestDestIdx] - seq.cumulativeSec[bestOriginIdx]
    );
    const totalWalkM = Math.round(bestOriginWalk + bestDestWalk);
    const totalSec =
      rideSec + bestOriginWalk / WALK_SPEED_MS + bestDestWalk / WALK_SPEED_MS;

    results.push({
      id: `direct:${seq.mode}:${seq.lineId}:${seq.stops[bestOriginIdx].id}:${seq.stops[bestDestIdx].id}`,
      originStop: origin,
      destinationStop: destination,
      totalMinutes: Math.max(1, Math.round(totalSec / 60)),
      transfers: 0,
      walkMeters: totalWalkM,
      walkAccessM: Math.round(bestOriginWalk),
      transferWalkM: 0,
      walkEgressM: Math.round(bestDestWalk),
      legs: [
        {
          mode: seq.mode,
          lineId: seq.lineId,
          lineLabel: seq.lineLabel,
          lineName: seq.lineName,
          color: seq.color,
          textColor: seq.textColor,
          fromStop: seq.stops[bestOriginIdx],
          toStop: seq.stops[bestDestIdx],
          stopCount: bestDestIdx - bestOriginIdx,
          durationMin: Math.max(1, Math.round(rideSec / 60)),
          pathCoords: sliceShapeBetweenStops(
            seq.shape,
            seq.stops[bestOriginIdx],
            seq.stops[bestDestIdx],
            seq.stops.slice(bestOriginIdx, bestDestIdx + 1)
          ),
        },
      ],
    });
  }

  // 2. Index every stop that can reach destination via leg 2 (grid-accelerated)
  interface SecondLegEntry {
    seq: LineSequence;
    boardIdx: number;
    boardStop: PlannerStop;
    alightIdx: number;
    alightStop: PlannerStop;
    rideSec: number;
    destWalkM: number;
  }

  const secondLegGrid = new Map<string, SecondLegEntry[]>();

  for (const seq of sequences) {
    let destIdx = -1;
    let bestDestWalk = Infinity;
    for (let j = seq.stops.length - 1; j >= 1; j--) {
      const dWalk = destWalkMap.get(seq.stops[j].key);
      if (dWalk !== undefined && dWalk < bestDestWalk) {
        bestDestWalk = dWalk;
        destIdx = j;
      }
    }
    if (destIdx <= 0) continue;

    for (let b = 0; b < destIdx; b++) {
      const bStop = seq.stops[b];
      const rideSec = Math.max(60, seq.cumulativeSec[destIdx] - seq.cumulativeSec[b]);
      const gKey = gridKey(bStop.lat, bStop.lng);
      let list = secondLegGrid.get(gKey);
      if (!list) {
        list = [];
        secondLegGrid.set(gKey, list);
      }
      list.push({
        seq,
        boardIdx: b,
        boardStop: bStop,
        alightIdx: destIdx,
        alightStop: seq.stops[destIdx],
        rideSec,
        destWalkM: bestDestWalk,
      });
    }
  }

  // 3. 1-transfer routes (same-network or intermodal within 320m walk)
  const bestByPair = new Map<string, PlannedJourney>();

  for (const seq1 of sequences) {
    let originIdx = -1;
    let bestOriginWalk = Infinity;
    for (let i = 0; i < seq1.stops.length - 1; i++) {
      const oWalk = originWalkMap.get(seq1.stops[i].key);
      if (oWalk !== undefined && oWalk < bestOriginWalk) {
        bestOriginWalk = oWalk;
        originIdx = i;
      }
    }
    if (originIdx < 0) continue;

    for (let t = originIdx + 1; t < seq1.stops.length; t++) {
      const tStop = seq1.stops[t];
      const ride1Sec = Math.max(60, seq1.cumulativeSec[t] - seq1.cumulativeSec[originIdx]);
      const gLat = Math.floor(tStop.lat / GRID_LAT_STEP);
      const gLng = Math.floor(tStop.lng / GRID_LNG_STEP);

      for (let dLat = -1; dLat <= 1; dLat++) {
        for (let dLng = -1; dLng <= 1; dLng++) {
          const candidates = secondLegGrid.get(`${gLat + dLat}:${gLng + dLng}`);
          if (!candidates) continue;

          for (const leg2 of candidates) {
            if (leg2.seq.mode === seq1.mode && leg2.seq.lineId === seq1.lineId) continue;

            const tWalkM =
              tStop.key === leg2.boardStop.key
                ? 0
                : haversineMeters(
                    tStop.lng,
                    tStop.lat,
                    leg2.boardStop.lng,
                    leg2.boardStop.lat
                  );
            if (tWalkM > MAX_TRANSFER_WALK_M) continue;

            const totalWalkM = Math.round(bestOriginWalk + tWalkM + leg2.destWalkM);
            const totalSec =
              ride1Sec +
              TRANSFER_WAIT_SEC +
              leg2.rideSec +
              totalWalkM / WALK_SPEED_MS;
            const totalMin = Math.max(2, Math.round(totalSec / 60));

            const pairKey = `${seq1.mode}:${seq1.lineId}>${leg2.seq.mode}:${leg2.seq.lineId}`;
            const prev = bestByPair.get(pairKey);
            if (!prev || totalMin < prev.totalMinutes || (totalMin === prev.totalMinutes && totalWalkM < prev.walkMeters)) {
              bestByPair.set(pairKey, {
                id: `x1:${pairKey}:${seq1.stops[originIdx].id}:${tStop.id}:${leg2.boardStop.id}:${leg2.alightStop.id}`,
                originStop: origin,
                destinationStop: destination,
                totalMinutes: totalMin,
                transfers: 1,
                walkMeters: totalWalkM,
                walkAccessM: Math.round(bestOriginWalk),
                transferWalkM: Math.round(tWalkM),
                walkEgressM: Math.round(leg2.destWalkM),
                legs: [
                  {
                    mode: seq1.mode,
                    lineId: seq1.lineId,
                    lineLabel: seq1.lineLabel,
                    lineName: seq1.lineName,
                    color: seq1.color,
                    textColor: seq1.textColor,
                    fromStop: seq1.stops[originIdx],
                    toStop: tStop,
                    stopCount: t - originIdx,
                    durationMin: Math.max(1, Math.round(ride1Sec / 60)),
                    pathCoords: sliceShapeBetweenStops(
                      seq1.shape,
                      seq1.stops[originIdx],
                      tStop,
                      seq1.stops.slice(originIdx, t + 1)
                    ),
                  },
                  {
                    mode: leg2.seq.mode,
                    lineId: leg2.seq.lineId,
                    lineLabel: leg2.seq.lineLabel,
                    lineName: leg2.seq.lineName,
                    color: leg2.seq.color,
                    textColor: leg2.seq.textColor,
                    fromStop: leg2.boardStop,
                    toStop: leg2.alightStop,
                    stopCount: leg2.alightIdx - leg2.boardIdx,
                    durationMin: Math.max(1, Math.round(leg2.rideSec / 60)),
                    pathCoords: sliceShapeBetweenStops(
                      leg2.seq.shape,
                      leg2.boardStop,
                      leg2.alightStop,
                      leg2.seq.stops.slice(leg2.boardIdx, leg2.alightIdx + 1)
                    ),
                  },
                ],
              });
            }
          }
        }
      }
    }
  }

  for (const j of bestByPair.values()) {
    results.push(j);
  }

  // Deduplicate by exact line sequence signature
  const deduped = new Map<string, PlannedJourney>();
  for (const j of results) {
    const sig = j.legs.map((l) => `${l.mode}:${l.lineId}`).join(">");
    const existing = deduped.get(sig);
    if (!existing || j.totalMinutes < existing.totalMinutes) {
      deduped.set(sig, j);
    }
  }

  const finalResults = [...deduped.values()].sort((a, b) => {
    const scoreA = a.totalMinutes + a.transfers * 5 + walkMinutes(a.walkMeters) * 0.5;
    const scoreB = b.totalMinutes + b.transfers * 5 + walkMinutes(b.walkMeters) * 0.5;
    return scoreA - scoreB || a.transfers - b.transfers;
  });

  // Suppress slow 1-transfer options if we already have strong direct options
  const fastDirect = finalResults.find((j) => j.transfers === 0);
  const filtered = (
    fastDirect
      ? finalResults.filter(
          (j) => j.transfers === 0 || j.totalMinutes <= fastDirect.totalMinutes + 8
        )
      : finalResults
  ).slice(0, 4);

  if (typeof simClockSec === "number" && Number.isFinite(simClockSec)) {
    for (const j of filtered) {
      const leg0 = j.legs[0];
      if (!leg0) continue;
      let waitSec: number | undefined;

      if (leg0.mode === "metro") {
        const deps = getUpcomingDepartures(
          leg0.fromStop.id,
          simClockSec,
          new Set([leg0.lineId as LineId]),
          3
        );
        if (deps.length > 0) waitSec = Math.max(0, deps[0].etaSec);
      } else if (leg0.mode === "cp") {
        const deps = getCpUpcomingDepartures(
          leg0.fromStop.id,
          simClockSec,
          new Set([leg0.lineId as CpLineId]),
          3
        );
        if (deps.length > 0) waitSec = Math.max(0, deps[0].etaSec);
      } else if (leg0.mode === "stcp" && stcpNetwork) {
        const stop = stcpNetwork.stopMap.get(leg0.fromStop.id);
        if (stop) {
          const arrs = stcpNetwork
            .computeStopArrivals(stop, [], simClockSec)
            .filter((a) => a.vehicle.lineId === leg0.lineId);
          if (arrs.length > 0) waitSec = Math.max(0, arrs[0].etaSec);
        }
      } else if (leg0.mode === "unir" && unirNetwork) {
        const stop = unirNetwork.stopMap.get(leg0.fromStop.id);
        if (stop) {
          const arrs = unirNetwork
            .computeStopArrivals(stop, [], simClockSec)
            .filter((a) => a.vehicle.lineId === leg0.lineId);
          if (arrs.length > 0) waitSec = Math.max(0, arrs[0].etaSec);
        }
      }

      if (waitSec !== undefined) {
        j.nextDepartureSec = waitSec;
        j.nextDepartureClock = formatClockShort(simClockSec + waitSec);
        j.estimatedArrivalClock = formatClockShort(
          simClockSec + waitSec + j.totalMinutes * 60
        );
      }
    }
  }

  return filtered;
}

export function resolvePlannerStopByKey(
  key: string,
  stcpNetwork: StcpPlannerNetwork | null,
  unirNetwork: UnirPlannerNetwork | null
): PlannerStop | null {
  const colon = key.indexOf(":");
  if (colon <= 0) return null;
  const mode = key.slice(0, colon) as TransitMode;
  const id = key.slice(colon + 1);
  if (!id) return null;

  if (mode === "metro") return getMetroPlannerStop(id);
  if (mode === "cp") return getCpPlannerStop(id);
  if (mode === "stcp" && stcpNetwork) {
    const st = stcpNetwork.stopMap.get(id);
    if (!st) return null;
    return {
      key: makeStopKey("stcp", st.id),
      mode: "stcp",
      id: st.id,
      name: st.name,
      code: st.code,
      lat: st.lat,
      lng: st.lng,
      lines: st.lines,
      normName: normalizeSearchText(st.name),
      normCode: normalizeSearchText(st.code),
    };
  }
  if (mode === "unir" && unirNetwork) {
    const st = unirNetwork.stopMap.get(id);
    if (!st) return null;
    return {
      key: makeStopKey("unir", st.id),
      mode: "unir",
      id: st.id,
      name: st.name,
      code: st.code,
      lat: st.lat,
      lng: st.lng,
      lines: st.lines,
      normName: normalizeSearchText(st.name),
      normCode: normalizeSearchText(st.code),
    };
  }
  return null;
}

export function getMetroPlannerStop(id: string): PlannerStop | null {
  const st = metroStationMap.get(id);
  if (!st) return null;
  return {
    key: makeStopKey("metro", st.id),
    mode: "metro",
    id: st.id,
    name: st.name,
    lat: st.lat,
    lng: st.lng,
    lines: st.lines,
    normName: normalizeSearchText(st.name),
    normCode: "",
  };
}

export function getCpPlannerStop(id: string): PlannerStop | null {
  const st = cpStationMap.get(id);
  if (!st) return null;
  return {
    key: makeStopKey("cp", st.id),
    mode: "cp",
    id: st.id,
    name: st.name,
    lat: st.lat,
    lng: st.lng,
    lines: st.lines,
    normName: normalizeSearchText(st.name),
    normCode: "",
  };
}

export interface PlannedJourneyGeoJson {
  linesGeoJson: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  pointsGeoJson: GeoJSON.FeatureCollection<GeoJSON.Point>;
  bounds: [[number, number], [number, number]] | null;
}

export function buildPlannedJourneyGeoJson(
  journey: PlannedJourney | null
): PlannedJourneyGeoJson {
  const lineFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  const pointFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [];

  if (!journey || journey.legs.length === 0) {
    return {
      linesGeoJson: { type: "FeatureCollection", features: lineFeatures },
      pointsGeoJson: { type: "FeatureCollection", features: pointFeatures },
      bounds: null,
    };
  }

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  const expandBounds = (lng: number, lat: number) => {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  };

  // Walking access from origin to first boarding stop
  const firstBoard = journey.legs[0].fromStop;
  const accessDist = haversineMeters(
    journey.originStop.lng,
    journey.originStop.lat,
    firstBoard.lng,
    firstBoard.lat
  );
  if (accessDist >= 30) {
    lineFeatures.push({
      type: "Feature",
      properties: { kind: "walk" },
      geometry: {
        type: "LineString",
        coordinates: [
          [journey.originStop.lng, journey.originStop.lat],
          [firstBoard.lng, firstBoard.lat],
        ],
      },
    });
    expandBounds(journey.originStop.lng, journey.originStop.lat);
  }

  for (let i = 0; i < journey.legs.length; i++) {
    const leg = journey.legs[i];
    const coords =
      leg.pathCoords.length >= 2
        ? leg.pathCoords
        : ([
            [leg.fromStop.lng, leg.fromStop.lat],
            [leg.toStop.lng, leg.toStop.lat],
          ] as [number, number][]);

    for (const [lng, lat] of coords) expandBounds(lng, lat);

    lineFeatures.push({
      type: "Feature",
      properties: {
        kind: "transit",
        mode: leg.mode,
        lineId: leg.lineId,
        lineLabel: leg.lineLabel,
        color: leg.color,
      },
      geometry: {
        type: "LineString",
        coordinates: coords,
      },
    });

    // Transfer walk connector & marker
    if (i < journey.legs.length - 1) {
      const nextLeg = journey.legs[i + 1];
      const tDist = haversineMeters(
        leg.toStop.lng,
        leg.toStop.lat,
        nextLeg.fromStop.lng,
        nextLeg.fromStop.lat
      );
      if (tDist >= 30) {
        lineFeatures.push({
          type: "Feature",
          properties: { kind: "walk" },
          geometry: {
            type: "LineString",
            coordinates: [
              [leg.toStop.lng, leg.toStop.lat],
              [nextLeg.fromStop.lng, nextLeg.fromStop.lat],
            ],
          },
        });
      }
      pointFeatures.push({
        type: "Feature",
        properties: {
          kind: "transfer",
          color: "#f59e0b",
          label: `Troca · ${leg.toStop.name}`,
        },
        geometry: {
          type: "Point",
          coordinates: [leg.toStop.lng, leg.toStop.lat],
        },
      });
    }
  }

  // Walking egress from last alight stop to destination
  const lastAlight = journey.legs[journey.legs.length - 1].toStop;
  const egressDist = haversineMeters(
    lastAlight.lng,
    lastAlight.lat,
    journey.destinationStop.lng,
    journey.destinationStop.lat
  );
  if (egressDist >= 30) {
    lineFeatures.push({
      type: "Feature",
      properties: { kind: "walk" },
      geometry: {
        type: "LineString",
        coordinates: [
          [lastAlight.lng, lastAlight.lat],
          [journey.destinationStop.lng, journey.destinationStop.lat],
        ],
      },
    });
    expandBounds(journey.destinationStop.lng, journey.destinationStop.lat);
  }

  pointFeatures.push(
    {
      type: "Feature",
      properties: {
        kind: "origin",
        color: "#10b981",
        label: `A · ${journey.originStop.name}`,
      },
      geometry: {
        type: "Point",
        coordinates: [journey.originStop.lng, journey.originStop.lat],
      },
    },
    {
      type: "Feature",
      properties: {
        kind: "destination",
        color: "#e11d48",
        label: `B · ${journey.destinationStop.name}`,
      },
      geometry: {
        type: "Point",
        coordinates: [journey.destinationStop.lng, journey.destinationStop.lat],
      },
    }
  );

  expandBounds(journey.originStop.lng, journey.originStop.lat);
  expandBounds(journey.destinationStop.lng, journey.destinationStop.lat);

  const bounds: [[number, number], [number, number]] | null = Number.isFinite(minLng)
    ? [
        [minLng, minLat],
        [maxLng, maxLat],
      ]
    : null;

  return {
    linesGeoJson: { type: "FeatureCollection", features: lineFeatures },
    pointsGeoJson: { type: "FeatureCollection", features: pointFeatures },
    bounds,
  };
}
