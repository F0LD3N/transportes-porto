import { lineMap, lines, stations } from "@/lib/metro-engine";
import { cpLineMap, cpLines, cpStations } from "@/lib/cp-engine";
import type { BusNetwork } from "@/lib/bus-engine";
import type { BusVehicle } from "@/types/bus";
import type { ActiveCpTrain, CpLineId } from "@/types/cp";
import type { ActiveTrain, LineId, UserLocation } from "@/types/metro";

const LINE_OFFSETS: Record<LineId, number> = {
  A: -3.4,
  B: -2.0,
  C: -0.6,
  D: 0,
  E: 1.0,
  F: 2.5,
};

export const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

export function buildLinesGeoJson(): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: "FeatureCollection",
    features: lines.map((line) => ({
      type: "Feature",
      properties: {
        lineId: line.id,
        color: line.color,
        offset: LINE_OFFSETS[line.id] ?? 0,
      },
      geometry: { type: "LineString", coordinates: line.shape },
    })),
  };
}

export function buildStationsGeoJson(
  visibleLines: Set<LineId>,
  extraStationIds?: Set<string>
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: stations
      .filter(
        (st) =>
          st.lines.some((l) => visibleLines.has(l)) ||
          Boolean(extraStationIds?.has(st.id))
      )
      .map((st) => ({
        type: "Feature",
        properties: { id: st.id, name: st.name, isHub: st.isHub ? 1 : 0 },
        geometry: { type: "Point", coordinates: [st.lng, st.lat] },
      })),
  };
}

export function buildTrainsPointsGeoJson(
  trains: ActiveTrain[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: trains.map((tr) => ({
      type: "Feature",
      properties: {
        tripId: tr.tripId,
        lineId: tr.lineId,
        color: lineMap.get(tr.lineId)?.color ?? "#0f172a",
        badgeIcon: `train-badge-${tr.lineId}`,
      },
      geometry: { type: "Point", coordinates: [tr.lng, tr.lat] },
    })),
  };
}

export function buildBusLinesGeoJson<G extends string>(
  network: BusNetwork<G> | null
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  if (!network) return { type: "FeatureCollection", features: [] };
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  for (const line of network.lines) {
    if (line.shape.length >= 2) {
      features.push({
        type: "Feature",
        properties: { lineId: line.id, color: line.color, direction: 0 },
        geometry: { type: "LineString", coordinates: line.shape },
      });
    }
    if (line.shapeInbound && line.shapeInbound.length >= 2) {
      features.push({
        type: "Feature",
        properties: { lineId: line.id, color: line.color, direction: 1 },
        geometry: { type: "LineString", coordinates: line.shapeInbound },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

export function buildBusStopsGeoJson<G extends string>(
  network: BusNetwork<G> | null,
  visibleLines: Set<string>,
  extraStopIds?: Set<string>
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const hasExtra = Boolean(extraStopIds && extraStopIds.size > 0);
  if (!network || (visibleLines.size === 0 && !hasExtra)) {
    return { type: "FeatureCollection", features: [] };
  }
  return {
    type: "FeatureCollection",
    features: network.allStops
      .filter(
        (st) =>
          st.lines.some((l) => visibleLines.has(l)) ||
          Boolean(extraStopIds?.has(st.id))
      )
      .map((st) => ({
        type: "Feature",
        properties: { id: st.id, name: st.name },
        geometry: { type: "Point", coordinates: [st.lng, st.lat] },
      })),
  };
}

export function buildBusVehiclesGeoJson<G extends string>(
  operator: "stcp" | "unir",
  network: BusNetwork<G> | null,
  vehicles: BusVehicle[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  if (!network || vehicles.length === 0) {
    return { type: "FeatureCollection", features: [] };
  }
  const fallbackColor = operator === "unir" ? "#009B77" : "#0072CE";
  return {
    type: "FeatureCollection",
    features: vehicles.map((v) => ({
      type: "Feature",
      properties: {
        vehicleId: v.id,
        lineId: v.lineId,
        color: network.lineMap.get(v.lineId)?.color ?? fallbackColor,
        badgeIcon: `${operator}-badge-${v.lineId}`,
      },
      geometry: { type: "Point", coordinates: [v.lng, v.lat] },
    })),
  };
}

export function buildUserLocationGeoJson(
  loc: UserLocation | null
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  if (!loc) return { type: "FeatureCollection", features: [] };
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { accuracyM: Math.max(8, loc.accuracyM) },
        geometry: { type: "Point", coordinates: [loc.lng, loc.lat] },
      },
    ],
  };
}

export function buildCpLinesGeoJson(): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: "FeatureCollection",
    features: cpLines.map((line) => ({
      type: "Feature",
      properties: {
        lineId: line.id,
        color: line.color,
      },
      geometry: { type: "LineString", coordinates: line.shape },
    })),
  };
}

export function buildCpStationsGeoJson(
  visibleLines: Set<CpLineId>,
  extraStationIds?: Set<string>
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: cpStations
      .filter(
        (st) =>
          st.lines.some((l) => visibleLines.has(l)) ||
          Boolean(extraStationIds?.has(st.id))
      )
      .map((st) => ({
        type: "Feature",
        properties: { id: st.id, name: st.name, isHub: st.isHub ? 1 : 0 },
        geometry: { type: "Point", coordinates: [st.lng, st.lat] },
      })),
  };
}

export function buildCpTrainsPointsGeoJson(
  trains: ActiveCpTrain[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: trains.map((tr) => ({
      type: "Feature",
      properties: {
        tripId: tr.tripId,
        lineId: tr.lineId,
        color: cpLineMap.get(tr.lineId)?.color ?? "#006A4E",
        badgeIcon: `cp-badge-${tr.lineId}`,
      },
      geometry: { type: "Point", coordinates: [tr.lng, tr.lat] },
    })),
  };
}
