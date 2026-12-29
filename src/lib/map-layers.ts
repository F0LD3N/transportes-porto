import type * as maplibregl from "maplibre-gl";
import type { BusNetwork } from "@/lib/bus-engine";
import { createBusBadgeImage, createTrainBadgeImage } from "@/lib/map-badges";
import {
  buildBusLinesGeoJson,
  buildBusStopsGeoJson,
  buildBusVehiclesGeoJson,
  buildLinesGeoJson,
  buildStationsGeoJson,
  buildTrainsPointsGeoJson,
  buildUserLocationGeoJson,
} from "@/lib/map-geojson";
import { lineMap, lines } from "@/lib/metro-engine";
import {
  createTransit3DLayer,
  type Transit3DLayerState,
} from "@/lib/transit-3d-layer";
import type { ActiveTrain, LineId, UserLocation } from "@/types/metro";
import type { BusVehicle, TransitMode } from "@/types/bus";
import type { StcpGroupId } from "@/types/stcp";
import type { UnirGroupId } from "@/types/unir";

export const METRO_LAYER_IDS = [
  "metro-lines-base",
  "metro-lines-core",
  "metro-stations-hit",
  "metro-stations-selected",
  "metro-stations-outer",
  "metro-stations-labels",
  "metro-trains-hit",
  "metro-trains-selected",
  "metro-trains-badge",
] as const;

export const STCP_LAYER_IDS = [
  "stcp-lines-base",
  "stcp-lines-core",
  "stcp-stops-hit",
  "stcp-stops-selected",
  "stcp-stops-outer",
  "stcp-stops-labels",
  "stcp-vehicles-hit",
  "stcp-vehicles-selected",
  "stcp-vehicles-badge",
] as const;

export const UNIR_LAYER_IDS = [
  "unir-lines-base",
  "unir-lines-core",
  "unir-stops-hit",
  "unir-stops-selected",
  "unir-stops-outer",
  "unir-stops-labels",
  "unir-vehicles-hit",
  "unir-vehicles-selected",
  "unir-vehicles-badge",
] as const;

export function handleMissingBadgeImage(
  map: maplibregl.Map,
  id: string,
  stcpNetwork: BusNetwork<StcpGroupId> | null,
  unirNetwork: BusNetwork<UnirGroupId> | null
) {
  if (map.hasImage(id)) return;

  if (id.startsWith("train-badge-")) {
    const lineId = id.slice("train-badge-".length) as LineId;
    const line = lineMap.get(lineId);
    if (!line) return;
    map.addImage(
      id,
      createTrainBadgeImage(line.shortName, line.color, line.textColor),
      { pixelRatio: 2 }
    );
    return;
  }

  if (id.startsWith("stcp-badge-")) {
    const lineId = id.slice("stcp-badge-".length);
    const line = stcpNetwork?.lineMap.get(lineId);
    map.addImage(
      id,
      createBusBadgeImage(
        lineId,
        line?.color ?? "#0072CE",
        line?.textColor ?? "#FFFFFF"
      ),
      { pixelRatio: 2 }
    );
    return;
  }

  if (id.startsWith("unir-badge-")) {
    const lineId = id.slice("unir-badge-".length);
    const line = unirNetwork?.lineMap.get(lineId);
    map.addImage(
      id,
      createBusBadgeImage(
        lineId,
        line?.color ?? "#009B77",
        line?.textColor ?? "#FFFFFF"
      ),
      { pixelRatio: 2 }
    );
  }
}

export function declutterAndThemeBasemap(map: maplibregl.Map, isDark: boolean) {
  const styleLayers = map.getStyle()?.layers ?? [];
  for (const layer of styleLayers) {
    const sourceLayer =
      "source-layer" in layer ? String(layer["source-layer"] ?? "") : "";
    if (
      layer.type === "symbol" &&
      (sourceLayer === "transportation_name" ||
        /highway-name|highway-shield|road_shield/i.test(layer.id))
    ) {
      map.setLayoutProperty(layer.id, "visibility", "none");
    } else if (layer.id === "water" && layer.type === "fill") {
      map.setPaintProperty(layer.id, "fill-color", isDark ? "#0f2940" : "#bdd2de");
    } else if (layer.id === "waterway" && layer.type === "line") {
      map.setPaintProperty(layer.id, "line-color", isDark ? "#0f2940" : "#bdd2de");
    } else if (layer.id === "building" && layer.type === "fill") {
      map.setPaintProperty(
        layer.id,
        "fill-color",
        isDark ? "#1e293b" : "#e9eef4"
      );
      map.setPaintProperty(layer.id, "fill-opacity", isDark ? 0.65 : 0.55);
      map.setPaintProperty(
        layer.id,
        "fill-outline-color",
        isDark ? "#334155" : "#e2e8f0"
      );
    }
  }
}

export function syncLayerVisibility(map: maplibregl.Map, mode: TransitMode) {
  const metroVis = mode === "metro" ? "visible" : "none";
  const stcpVis = mode === "stcp" ? "visible" : "none";
  const unirVis = mode === "unir" ? "visible" : "none";

  for (const id of METRO_LAYER_IDS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", metroVis);
  }
  for (const id of STCP_LAYER_IDS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", stcpVis);
  }
  for (const id of UNIR_LAYER_IDS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", unirVis);
  }
}

interface EnsureBusOperatorParams<G extends string> {
  map: maplibregl.Map;
  operator: "stcp" | "unir";
  accentColor: string;
  network: BusNetwork<G> | null;
  visibleLines: Set<string>;
  vehicles: BusVehicle[];
  selectedStopId: string | null;
  selectedVehicleId: string | null;
  visibility: "visible" | "none";
  isDark: boolean;
}

function ensureBusOperatorLayers<G extends string>({
  map,
  operator,
  accentColor,
  network,
  visibleLines,
  vehicles,
  selectedStopId,
  selectedVehicleId,
  visibility,
  isDark,
}: EnsureBusOperatorParams<G>) {
  const filter: maplibregl.FilterSpecification = [
    "in",
    ["get", "lineId"],
    ["literal", [...visibleLines]],
  ];

  const linesSrc = `${operator}-lines`;
  const stopsSrc = `${operator}-stops`;
  const vehSrc = `${operator}-vehicles`;

  if (!map.getSource(linesSrc)) {
    map.addSource(linesSrc, {
      type: "geojson",
      data: buildBusLinesGeoJson(network),
    });
  }

  if (!map.getLayer(`${operator}-lines-base`)) {
    map.addLayer({
      id: `${operator}-lines-base`,
      type: "line",
      source: linesSrc,
      filter,
      layout: { visibility, "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": isDark ? "#020617" : "#334155",
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          3.5,
          13,
          5.6,
          16,
          8.0,
        ],
        "line-opacity": isDark ? 0.65 : 0.42,
      },
    });
  }

  if (!map.getLayer(`${operator}-lines-core`)) {
    map.addLayer({
      id: `${operator}-lines-core`,
      type: "line",
      source: linesSrc,
      filter,
      layout: { visibility, "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          2.2,
          13,
          3.6,
          16,
          5.0,
        ],
        "line-opacity": 0.9,
      },
    });
  }

  if (!map.getSource(stopsSrc)) {
    map.addSource(stopsSrc, {
      type: "geojson",
      data: buildBusStopsGeoJson(network, visibleLines),
    });
  }

  if (!map.getLayer(`${operator}-stops-hit`)) {
    map.addLayer({
      id: `${operator}-stops-hit`,
      type: "circle",
      source: stopsSrc,
      layout: { visibility },
      paint: {
        "circle-radius": 18,
        "circle-color": "#000000",
        "circle-opacity": 0.01,
      },
    });
  }

  if (!map.getLayer(`${operator}-stops-selected`)) {
    map.addLayer({
      id: `${operator}-stops-selected`,
      type: "circle",
      source: stopsSrc,
      filter: ["==", ["get", "id"], selectedStopId ?? ""],
      layout: { visibility },
      paint: {
        "circle-radius": 13,
        "circle-color": accentColor,
        "circle-opacity": 0.25,
        "circle-stroke-width": 2.5,
        "circle-stroke-color": accentColor,
      },
    });
  }

  if (!map.getLayer(`${operator}-stops-outer`)) {
    map.addLayer({
      id: `${operator}-stops-outer`,
      type: "circle",
      source: stopsSrc,
      layout: { visibility },
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          3.2,
          14,
          5.0,
        ],
        "circle-color": isDark ? "#0f172a" : "#ffffff",
        "circle-stroke-color": isDark ? "#e2e8f0" : "#334155",
        "circle-stroke-width": 2,
      },
    });
  }

  if (map.getStyle()?.glyphs && !map.getLayer(`${operator}-stops-labels`)) {
    map.addLayer({
      id: `${operator}-stops-labels`,
      type: "symbol",
      source: stopsSrc,
      minzoom: 12.6,
      layout: {
        visibility,
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 10, 15, 12.5],
        "text-anchor": "left",
        "text-offset": [0.85, 0],
        "text-optional": true,
      },
      paint: {
        "text-color": isDark ? "#f1f5f9" : "#0f172a",
        "text-halo-color": isDark
          ? "rgba(15, 23, 42, 0.92)"
          : "rgba(255, 255, 255, 0.94)",
        "text-halo-width": 1.6,
      },
    });
  }

  if (!map.getSource(vehSrc)) {
    map.addSource(vehSrc, {
      type: "geojson",
      data: buildBusVehiclesGeoJson(operator, network, vehicles),
    });
  }

  if (!map.getLayer(`${operator}-vehicles-hit`)) {
    map.addLayer({
      id: `${operator}-vehicles-hit`,
      type: "circle",
      source: vehSrc,
      layout: { visibility },
      paint: {
        "circle-radius": 28,
        "circle-color": "#000000",
        "circle-opacity": 0.01,
      },
    });
  }

  if (!map.getLayer(`${operator}-vehicles-selected`)) {
    map.addLayer({
      id: `${operator}-vehicles-selected`,
      type: "circle",
      source: vehSrc,
      filter: ["==", ["get", "vehicleId"], selectedVehicleId ?? ""],
      layout: { visibility },
      paint: {
        "circle-radius": 20,
        "circle-color": ["get", "color"],
        "circle-opacity": 0.25,
        "circle-stroke-width": 2.5,
        "circle-stroke-color": isDark ? "#f8fafc" : "#0f172a",
      },
    });
  }

  if (!map.getLayer(`${operator}-vehicles-badge`)) {
    map.addLayer({
      id: `${operator}-vehicles-badge`,
      type: "symbol",
      source: vehSrc,
      layout: {
        visibility,
        "icon-image": ["get", "badgeIcon"],
        "icon-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          0.68,
          13,
          0.84,
          16,
          0.98,
        ],
        "icon-offset": [0, -28],
        "icon-rotation-alignment": "viewport",
        "icon-pitch-alignment": "viewport",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
  }
}

export interface EnsureTransitLayersParams {
  map: maplibregl.Map;
  mode: TransitMode;
  isDark: boolean;
  visibleLines: Set<LineId>;
  visibleStcpLines: Set<string>;
  visibleUnirLines: Set<string>;
  initialTrains: ActiveTrain[];
  initialStcpVehicles: BusVehicle[];
  initialUnirVehicles: BusVehicle[];
  stcpNetwork: BusNetwork<StcpGroupId> | null;
  unirNetwork: BusNetwork<UnirGroupId> | null;
  selectedStationId: string | null;
  selectedTrainId: string | null;
  selectedStcpStopId: string | null;
  selectedStcpVehicleId: string | null;
  selectedUnirStopId: string | null;
  selectedUnirVehicleId: string | null;
  userLocation: UserLocation | null;
  threeState: Transit3DLayerState;
}

export function ensureTransitLayers({
  map,
  mode,
  isDark,
  visibleLines,
  visibleStcpLines,
  visibleUnirLines,
  initialTrains,
  initialStcpVehicles,
  initialUnirVehicles,
  stcpNetwork,
  unirNetwork,
  selectedStationId,
  selectedTrainId,
  selectedStcpStopId,
  selectedStcpVehicleId,
  selectedUnirStopId,
  selectedUnirVehicleId,
  userLocation,
  threeState,
}: EnsureTransitLayersParams) {
  declutterAndThemeBasemap(map, isDark);

  // Pre-register the 6 tiny Metro badges; STCP & UNIR badges load lazily via styleimagemissing
  for (const line of lines) {
    const badgeId = `train-badge-${line.id}`;
    if (!map.hasImage(badgeId)) {
      map.addImage(
        badgeId,
        createTrainBadgeImage(line.shortName, line.color, line.textColor),
        { pixelRatio: 2 }
      );
    }
  }

  // Subtle 3D buildings
  if (
    map.getSource("openmaptiles") &&
    !map.getLayer("porto-3d-buildings")
  ) {
    map.addLayer({
      id: "porto-3d-buildings",
      type: "fill-extrusion",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 13,
      paint: {
        "fill-extrusion-color": isDark ? "#1e293b" : "#e2e8f0",
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 12],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          13,
          0,
          14,
          isDark ? 0.6 : 0.55,
          16,
          isDark ? 0.72 : 0.62,
        ],
      },
    });
  }

  const metroVis = mode === "metro" ? "visible" : "none";
  const stcpVis = mode === "stcp" ? "visible" : "none";
  const unirVis = mode === "unir" ? "visible" : "none";

  const metroFilter: maplibregl.FilterSpecification = [
    "in",
    ["get", "lineId"],
    ["literal", [...visibleLines]],
  ];

  // ---------- METRO LAYERS ----------
  if (!map.getSource("metro-lines")) {
    map.addSource("metro-lines", {
      type: "geojson",
      data: buildLinesGeoJson(),
    });
  }
  if (!map.getLayer("metro-lines-base")) {
    map.addLayer({
      id: "metro-lines-base",
      type: "line",
      source: "metro-lines",
      filter: metroFilter,
      layout: { visibility: metroVis, "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": isDark ? "#020617" : "#334155",
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 6.2, 13, 9.8, 16, 14],
        "line-opacity": isDark ? 0.92 : 0.9,
        "line-offset": ["get", "offset"],
      },
    });
  }
  if (!map.getLayer("metro-lines-core")) {
    map.addLayer({
      id: "metro-lines-core",
      type: "line",
      source: "metro-lines",
      filter: metroFilter,
      layout: { visibility: metroVis, "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3.4, 13, 5.8, 16, 8.2],
        "line-opacity": 1,
        "line-offset": ["get", "offset"],
      },
    });
  }
  if (!map.getSource("metro-stations")) {
    map.addSource("metro-stations", {
      type: "geojson",
      data: buildStationsGeoJson(visibleLines),
    });
  }
  if (!map.getLayer("metro-stations-hit")) {
    map.addLayer({
      id: "metro-stations-hit",
      type: "circle",
      source: "metro-stations",
      layout: { visibility: metroVis },
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 16, 14, 22],
        "circle-color": "#000000",
        "circle-opacity": 0.01,
      },
    });
  }
  if (!map.getLayer("metro-stations-selected")) {
    map.addLayer({
      id: "metro-stations-selected",
      type: "circle",
      source: "metro-stations",
      filter: ["==", ["get", "id"], selectedStationId ?? ""],
      layout: { visibility: metroVis },
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 12, 14, 17],
        "circle-color": "#0ea5e9",
        "circle-opacity": 0.28,
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#0284c7",
      },
    });
  }
  if (!map.getLayer("metro-stations-outer")) {
    map.addLayer({
      id: "metro-stations-outer",
      type: "circle",
      source: "metro-stations",
      layout: { visibility: metroVis },
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          ["case", ["==", ["get", "isHub"], 1], 5.5, 3.8],
          14,
          ["case", ["==", ["get", "isHub"], 1], 7.5, 5.5],
        ],
        "circle-color": isDark ? "#0f172a" : "#ffffff",
        "circle-stroke-color": isDark ? "#e2e8f0" : "#1e293b",
        "circle-stroke-width": 2.5,
      },
    });
  }
  if (map.getStyle()?.glyphs && !map.getLayer("metro-stations-labels")) {
    map.addLayer({
      id: "metro-stations-labels",
      type: "symbol",
      source: "metro-stations",
      minzoom: 12.2,
      layout: {
        visibility: metroVis,
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 10.5, 15, 13],
        "text-anchor": "left",
        "text-offset": [0.9, 0],
        "text-optional": true,
      },
      paint: {
        "text-color": isDark ? "#f1f5f9" : "#1e293b",
        "text-halo-color": isDark
          ? "rgba(15, 23, 42, 0.92)"
          : "rgba(255, 255, 255, 0.94)",
        "text-halo-width": 1.8,
      },
    });
  }

  // ---------- STCP & UNIR LAYERS ----------
  ensureBusOperatorLayers({
    map,
    operator: "stcp",
    accentColor: "#0072CE",
    network: stcpNetwork,
    visibleLines: visibleStcpLines,
    vehicles: initialStcpVehicles,
    selectedStopId: selectedStcpStopId,
    selectedVehicleId: selectedStcpVehicleId,
    visibility: stcpVis,
    isDark,
  });

  ensureBusOperatorLayers({
    map,
    operator: "unir",
    accentColor: "#009B77",
    network: unirNetwork,
    visibleLines: visibleUnirLines,
    vehicles: initialUnirVehicles,
    selectedStopId: selectedUnirStopId,
    selectedVehicleId: selectedUnirVehicleId,
    visibility: unirVis,
    isDark,
  });

  // ---------- METRO VEHICLE POINTS & BADGES ----------
  if (!map.getSource("metro-trains")) {
    map.addSource("metro-trains", {
      type: "geojson",
      data: buildTrainsPointsGeoJson(initialTrains),
    });
  }
  if (!map.getLayer("metro-trains-hit")) {
    map.addLayer({
      id: "metro-trains-hit",
      type: "circle",
      source: "metro-trains",
      layout: { visibility: metroVis },
      paint: {
        "circle-radius": 28,
        "circle-color": "#000000",
        "circle-opacity": 0.01,
      },
    });
  }
  if (!map.getLayer("metro-trains-selected")) {
    map.addLayer({
      id: "metro-trains-selected",
      type: "circle",
      source: "metro-trains",
      filter: ["==", ["get", "tripId"], selectedTrainId ?? ""],
      layout: { visibility: metroVis },
      paint: {
        "circle-radius": 22,
        "circle-color": ["get", "color"],
        "circle-opacity": 0.25,
        "circle-stroke-width": 2.5,
        "circle-stroke-color": isDark ? "#f8fafc" : "#0f172a",
      },
    });
  }
  if (!map.getLayer("metro-trains-badge")) {
    map.addLayer({
      id: "metro-trains-badge",
      type: "symbol",
      source: "metro-trains",
      layout: {
        visibility: metroVis,
        "icon-image": ["get", "badgeIcon"],
        "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.78, 13, 0.94, 16, 1.12],
        "icon-offset": [0, -28],
        "icon-rotation-alignment": "viewport",
        "icon-pitch-alignment": "viewport",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
  }

  // ---------- USER LOCATION BLUE DOT (visible across all modes) ----------
  if (!map.getSource("user-location")) {
    map.addSource("user-location", {
      type: "geojson",
      data: buildUserLocationGeoJson(userLocation),
    });
  }
  if (!map.getLayer("user-location-halo")) {
    map.addLayer({
      id: "user-location-halo",
      type: "circle",
      source: "user-location",
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          12,
          14,
          24,
          17,
          44,
        ],
        "circle-color": "#3b82f6",
        "circle-opacity": 0.18,
        "circle-stroke-width": 1,
        "circle-stroke-color": "#3b82f6",
        "circle-stroke-opacity": 0.35,
      },
    });
  }
  if (!map.getLayer("user-location-dot")) {
    map.addLayer({
      id: "user-location-dot",
      type: "circle",
      source: "user-location",
      paint: {
        "circle-radius": 6.5,
        "circle-color": "#2563eb",
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#ffffff",
      },
    });
  }

  // Shared Three.js layer below badges
  if (!map.getLayer("transit-3d-models")) {
    map.addLayer(createTransit3DLayer(threeState), "metro-trains-badge");
  }
}
