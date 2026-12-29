"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type {
  GeoJSONSource,
  MapLayerMouseEvent,
  StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  computeActiveTrains,
  formatDistance,
  getLocalDaySeconds,
  lineMap,
  lines,
  PORTO_CENTER,
  PORTO_MAX_BOUNDS,
  stationMap,
  stations,
} from "@/lib/metro-engine";
import type { ActiveTrain, FlyToRequest, LineId } from "@/types/metro";

interface MetroMapProps {
  visibleLines: Set<LineId>;
  selectedStationId: string | null;
  selectedTrainId: string | null;
  is3D: boolean;
  flyToRequest: FlyToRequest | null;
  onSelectStation: (stationId: string) => void;
  onSelectTrain: (trainId: string) => void;
  onClearSelection: () => void;
  onTick: (simSec: number, trains: ActiveTrain[]) => void;
}

const OPENFREEMAP_LIGHT_STYLE = "https://tiles.openfreemap.org/styles/positron";

const FALLBACK_LIGHT_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [
    {
      id: "light-bg",
      type: "background",
      paint: {
        "background-color": "#eef2f6",
      },
    },
  ],
};

const LINE_OFFSETS: Record<LineId, number> = {
  A: -3.4,
  B: -2.0,
  C: -0.6,
  D: 0,
  E: 1.0,
  F: 2.5,
};

const METERS_PER_DEG_LAT = 111320;
const CARRIAGE_HALF_W = 2.5; // 5m wide
const CARRIAGE_HALF_L = 9; // 18m long
const CARRIAGE_OFFSETS_M = [-19.8, 0, 19.8]; // 1.8m gap between 3 carriages

/**
 * Generates high-DPI circular line badges floating above the 3D extruded trains.
 */
function createTrainBadgeImage(
  letter: string,
  color: string,
  textColor: string
): ImageData {
  const size = 56;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const cx = size / 2;
  const cy = size / 2;

  // Soft drop shadow
  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
  ctx.filter = "blur(3px)";
  ctx.beginPath();
  ctx.arc(cx, cy + 2, 18.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp 2px white ring
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(cx, cy, 18.5, 0, Math.PI * 2);
  ctx.fill();

  // Official line color fill
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, 14.5, 0, Math.PI * 2);
  ctx.fill();

  // Bold letter
  ctx.fillStyle = textColor;
  ctx.font = "800 19px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, cx, cy + 1);

  return ctx.getImageData(0, 0, size, size);
}

function buildLinesGeoJson(): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: "FeatureCollection",
    features: lines.map((line) => ({
      type: "Feature",
      properties: {
        lineId: line.id,
        color: line.color,
        offset: LINE_OFFSETS[line.id] ?? 0,
      },
      geometry: {
        type: "LineString",
        coordinates: line.shape,
      },
    })),
  };
}

function buildStationsGeoJson(
  visibleLines: Set<LineId>
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: stations
      .filter((st) => st.lines.some((l) => visibleLines.has(l)))
      .map((st) => ({
        type: "Feature",
        properties: {
          id: st.id,
          name: st.name,
          isHub: st.isHub ? 1 : 0,
        },
        geometry: {
          type: "Point",
          coordinates: [st.lng, st.lat],
        },
      })),
  };
}

function buildTrainsPointsGeoJson(
  trains: ActiveTrain[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: trains.map((tr) => {
      const line = lineMap.get(tr.lineId);
      return {
        type: "Feature",
        properties: {
          tripId: tr.tripId,
          lineId: tr.lineId,
          color: line?.color ?? "#0f172a",
          badgeIcon: `train-badge-${tr.lineId}`,
        },
        geometry: {
          type: "Point",
          coordinates: [tr.lng, tr.lat],
        },
      };
    }),
  };
}

/**
 * Generates 3 aligned 3D-extrudable rectangular carriage polygons per active train
 * oriented along the train's exact geographic bearing.
 */
function buildTrains3DGeoJson(
  trains: ActiveTrain[]
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];

  for (let i = 0; i < trains.length; i++) {
    const tr = trains[i];
    const line = lineMap.get(tr.lineId);
    const color = line?.color ?? "#0f172a";

    const rad = (tr.bearing * Math.PI) / 180;
    const sinB = Math.sin(rad);
    const cosB = Math.cos(rad);
    // Perpendicular right vector
    const rX = cosB;
    const rY = -sinB;
    const metersPerDegLng =
      METERS_PER_DEG_LAT * Math.cos((tr.lat * Math.PI) / 180);

    for (let c = 0; c < CARRIAGE_OFFSETS_M.length; c++) {
      const offsetM = CARRIAGE_OFFSETS_M[c];
      const cxM = sinB * offsetM;
      const cyM = cosB * offsetM;

      // Four corners around carriage center (CCW order)
      const fX = sinB * CARRIAGE_HALF_L;
      const fY = cosB * CARRIAGE_HALF_L;
      const sX = rX * CARRIAGE_HALF_W;
      const sY = rY * CARRIAGE_HALF_W;

      const p0: [number, number] = [
        tr.lng + (cxM - fX - sX) / metersPerDegLng,
        tr.lat + (cyM - fY - sY) / METERS_PER_DEG_LAT,
      ];
      const p1: [number, number] = [
        tr.lng + (cxM - fX + sX) / metersPerDegLng,
        tr.lat + (cyM - fY + sY) / METERS_PER_DEG_LAT,
      ];
      const p2: [number, number] = [
        tr.lng + (cxM + fX + sX) / metersPerDegLng,
        tr.lat + (cyM + fY + sY) / METERS_PER_DEG_LAT,
      ];
      const p3: [number, number] = [
        tr.lng + (cxM + fX - sX) / metersPerDegLng,
        tr.lat + (cyM + fY - sY) / METERS_PER_DEG_LAT,
      ];

      features.push({
        type: "Feature",
        properties: {
          tripId: tr.tripId,
          lineId: tr.lineId,
          color,
          height: c === 2 ? 7.6 : 7.0,
          baseHeight: 0.2,
        },
        geometry: {
          type: "Polygon",
          coordinates: [[p0, p1, p2, p3, p0]],
        },
      });
    }
  }

  return {
    type: "FeatureCollection",
    features,
  };
}

interface FloatingTrainLabel {
  tripId: string;
  lineId: LineId;
  stationName: string;
  subtitle: string;
  x: number;
  y: number;
}

export default function MetroMap({
  visibleLines,
  selectedStationId,
  selectedTrainId,
  is3D,
  flyToRequest,
  onSelectStation,
  onSelectTrain,
  onClearSelection,
  onTick,
}: MetroMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loadedRef = useRef(false);
  const initial3DMountRef = useRef(true);

  const visibleLinesRef = useRef(visibleLines);
  const selectedStationRef = useRef(selectedStationId);
  const selectedTrainRef = useRef(selectedTrainId);
  const hoveredTrainRef = useRef<string | null>(null);
  const simSecRef = useRef<number>(0);
  const activeTrainsRef = useRef<ActiveTrain[]>([]);
  const onTickRef = useRef(onTick);
  const onSelectStationRef = useRef(onSelectStation);
  const onSelectTrainRef = useRef(onSelectTrain);
  const onClearSelectionRef = useRef(onClearSelection);

  const [hoveredStation, setHoveredStation] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const [floatingTrainLabel, setFloatingTrainLabel] =
    useState<FloatingTrainLabel | null>(null);

  useEffect(() => {
    visibleLinesRef.current = visibleLines;
  }, [visibleLines]);
  useEffect(() => {
    selectedStationRef.current = selectedStationId;
  }, [selectedStationId]);
  useEffect(() => {
    selectedTrainRef.current = selectedTrainId;
  }, [selectedTrainId]);
  useEffect(() => {
    onTickRef.current = onTick;
  }, [onTick]);
  useEffect(() => {
    onSelectStationRef.current = onSelectStation;
  }, [onSelectStation]);
  useEffect(() => {
    onSelectTrainRef.current = onSelectTrain;
  }, [onSelectTrain]);
  useEffect(() => {
    onClearSelectionRef.current = onClearSelection;
  }, [onClearSelection]);

  // Initialize MapLibre instance + rAF loop
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    simSecRef.current = getLocalDaySeconds();
    maplibregl.setWorkerUrl("/maplibre-gl-worker.js");

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OPENFREEMAP_LIGHT_STYLE,
      center: [PORTO_CENTER.lng, PORTO_CENTER.lat],
      zoom: 12.2,
      pitch: 56,
      bearing: -18,
      minZoom: 10.5,
      maxZoom: 16.5,
      maxBounds: PORTO_MAX_BOUNDS,
      pitchWithRotate: true,
      dragRotate: true,
      touchPitch: true,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      "bottom-right"
    );

    mapRef.current = map;

    let rafId = 0;
    let rafStarted = false;
    let fallbackApplied = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let lastGeoJsonUpdateMs = 0;
    let lastReactTickMs = 0;

    const clearFallbackTimer = () => {
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const applyFallbackStyle = () => {
      if (fallbackApplied || loadedRef.current) return;
      fallbackApplied = true;
      clearFallbackTimer();
      try {
        map.setStyle(FALLBACK_LIGHT_STYLE);
      } catch {
        // Ignore if map was already removed
      }
    };

    const updateFloatingLabel = () => {
      const targetId = selectedTrainRef.current ?? hoveredTrainRef.current;
      if (!targetId) {
        setFloatingTrainLabel(null);
        return;
      }
      const tr = activeTrainsRef.current.find((t) => t.tripId === targetId);
      if (!tr) {
        setFloatingTrainLabel(null);
        return;
      }
      const pt = map.project([tr.lng, tr.lat]);
      const stationName =
        tr.status === "stopped" ? tr.fromStationName : tr.toStationName;
      const subtitle =
        tr.status === "stopped"
          ? "na estação"
          : formatDistance(tr.distanceToNextM);

      setFloatingTrainLabel({
        tripId: tr.tripId,
        lineId: tr.lineId,
        stationName,
        subtitle,
        x: pt.x,
        y: pt.y,
      });
    };

    const animate = (nowMs: number) => {
      // Update GeoJSON at ~30fps for smooth 3D extrusion animation with low overhead
      if (nowMs - lastGeoJsonUpdateMs >= 33) {
        lastGeoJsonUpdateMs = nowMs;
        simSecRef.current = getLocalDaySeconds();

        const activeTrains = computeActiveTrains(
          simSecRef.current,
          visibleLinesRef.current
        );
        activeTrainsRef.current = activeTrains;

        if (loadedRef.current) {
          const src3d = map.getSource("metro-trains-3d") as
            | GeoJSONSource
            | undefined;
          if (src3d) {
            src3d.setData(buildTrains3DGeoJson(activeTrains));
          }
          const srcPts = map.getSource("metro-trains") as
            | GeoJSONSource
            | undefined;
          if (srcPts) {
            srcPts.setData(buildTrainsPointsGeoJson(activeTrains));
          }
        }

        if (nowMs - lastReactTickMs >= 280) {
          lastReactTickMs = nowMs;
          onTickRef.current(simSecRef.current, activeTrains);
          updateFloatingLabel();
        }
      }

      rafId = requestAnimationFrame(animate);
    };

    const ensureMetroLayers = () => {
      clearFallbackTimer();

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

      // Subtle 3D extruded buildings for Porto & Gaia (when OpenFreeMap source exists)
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
            "fill-extrusion-color": "#dce2ea",
            "fill-extrusion-height": [
              "coalesce",
              ["get", "render_height"],
              12,
            ],
            "fill-extrusion-base": [
              "coalesce",
              ["get", "render_min_height"],
              0,
            ],
            "fill-extrusion-opacity": [
              "interpolate",
              ["linear"],
              ["zoom"],
              13,
              0,
              14,
              0.52,
              16,
              0.66,
            ],
          },
        });
      }

      const activeFilter: maplibregl.FilterSpecification = [
        "in",
        ["get", "lineId"],
        ["literal", [...visibleLinesRef.current]],
      ];

      if (!map.getSource("metro-lines")) {
        map.addSource("metro-lines", {
          type: "geojson",
          data: buildLinesGeoJson(),
        });
      }

      // Dark-slate railway corridor base
      if (!map.getLayer("metro-lines-base")) {
        map.addLayer({
          id: "metro-lines-base",
          type: "line",
          source: "metro-lines",
          filter: activeFilter,
          layout: {
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": "#334155",
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5.2, 14, 9.2],
            "line-opacity": 0.85,
            "line-offset": ["get", "offset"],
          },
        });
      }

      // Vibrant official colored line core
      if (!map.getLayer("metro-lines-core")) {
        map.addLayer({
          id: "metro-lines-core",
          type: "line",
          source: "metro-lines",
          filter: activeFilter,
          layout: {
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": ["get", "color"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.8, 14, 5.2],
            "line-opacity": 0.98,
            "line-offset": ["get", "offset"],
          },
        });
      }

      if (!map.getSource("metro-stations")) {
        map.addSource("metro-stations", {
          type: "geojson",
          data: buildStationsGeoJson(visibleLinesRef.current),
        });
      }

      // Enlarged invisible touch target for effortless mobile tapping
      if (!map.getLayer("metro-stations-hit")) {
        map.addLayer({
          id: "metro-stations-hit",
          type: "circle",
          source: "metro-stations",
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              16,
              14,
              22,
            ],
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
          filter: ["==", ["get", "id"], selectedStationRef.current ?? ""],
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              12,
              14,
              17,
            ],
            "circle-color": "#0ea5e9",
            "circle-opacity": 0.25,
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#0284c7",
          },
        });
      }

      // Crisp hollow white-ringed stations with dark slate border
      if (!map.getLayer("metro-stations-outer")) {
        map.addLayer({
          id: "metro-stations-outer",
          type: "circle",
          source: "metro-stations",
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
            "circle-color": "#ffffff",
            "circle-stroke-color": "#1e293b",
            "circle-stroke-width": 2.5,
          },
        });
      }

      // Readable station name labels with soft white halo (requires style glyphs)
      if (map.getStyle()?.glyphs && !map.getLayer("metro-stations-labels")) {
        map.addLayer({
          id: "metro-stations-labels",
          type: "symbol",
          source: "metro-stations",
          minzoom: 12.2,
          layout: {
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Bold"],
            "text-size": [
              "interpolate",
              ["linear"],
              ["zoom"],
              12,
              10.5,
              15,
              13,
            ],
            "text-anchor": "left",
            "text-offset": [0.9, 0],
            "text-optional": true,
          },
          paint: {
            "text-color": "#1e293b",
            "text-halo-color": "rgba(255, 255, 255, 0.94)",
            "text-halo-width": 1.8,
          },
        });
      }

      // Initial active trains
      const initialTrains = computeActiveTrains(
        simSecRef.current,
        visibleLinesRef.current
      );
      activeTrainsRef.current = initialTrains;

      // 3D extruded 3-carriage train polygons
      if (!map.getSource("metro-trains-3d")) {
        map.addSource("metro-trains-3d", {
          type: "geojson",
          data: buildTrains3DGeoJson(initialTrains),
        });
      }

      if (!map.getLayer("metro-trains-3d")) {
        map.addLayer({
          id: "metro-trains-3d",
          type: "fill-extrusion",
          source: "metro-trains-3d",
          paint: {
            "fill-extrusion-color": ["get", "color"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-base": ["get", "baseHeight"],
            "fill-extrusion-opacity": 0.95,
            "fill-extrusion-vertical-gradient": true,
          },
        });
      }

      // Train center points for hit targets, selection ring & floating badges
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
          paint: {
            "circle-radius": 24,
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
          filter: ["==", ["get", "tripId"], selectedTrainRef.current ?? ""],
          paint: {
            "circle-radius": 22,
            "circle-color": ["get", "color"],
            "circle-opacity": 0.22,
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#0f172a",
          },
        });
      }

      if (!map.getLayer("metro-trains-badge")) {
        map.addLayer({
          id: "metro-trains-badge",
          type: "symbol",
          source: "metro-trains",
          layout: {
            "icon-image": ["get", "badgeIcon"],
            "icon-size": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              0.56,
              13,
              0.68,
              16,
              0.82,
            ],
            "icon-offset": [0, -14],
            "icon-rotation-alignment": "viewport",
            "icon-pitch-alignment": "viewport",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });
      }

      loadedRef.current = true;
      onTickRef.current(simSecRef.current, initialTrains);
      updateFloatingLabel();

      if (!rafStarted) {
        rafStarted = true;
        rafId = requestAnimationFrame(animate);
      }
    };

    const handleStyleLoad = () => {
      ensureMetroLayers();
    };

    const handleMapError = (e: { error?: unknown }) => {
      console.error("[MetroMap] MapLibre error:", e?.error ?? e);
    };

    fallbackTimer = setTimeout(() => {
      if (!loadedRef.current) {
        applyFallbackStyle();
      }
    }, 8000);

    const handleClick = (e: MapLayerMouseEvent) => {
      if (!loadedRef.current) return;
      const features = map.queryRenderedFeatures(e.point, {
        layers: ["metro-trains-3d", "metro-trains-hit", "metro-stations-hit"],
      });

      const trainFeature = features.find(
        (f: maplibregl.MapGeoJSONFeature) =>
          f.layer.id === "metro-trains-3d" || f.layer.id === "metro-trains-hit"
      );
      if (trainFeature?.properties?.tripId) {
        onSelectTrainRef.current(String(trainFeature.properties.tripId));
        return;
      }

      const stationFeature = features.find(
        (f: maplibregl.MapGeoJSONFeature) => f.layer.id === "metro-stations-hit"
      );
      if (stationFeature?.properties?.id) {
        onSelectStationRef.current(String(stationFeature.properties.id));
        return;
      }

      onClearSelectionRef.current();
    };

    const handleMouseMove = (e: MapLayerMouseEvent) => {
      if (!loadedRef.current) return;
      const features = map.queryRenderedFeatures(e.point, {
        layers: ["metro-trains-3d", "metro-trains-hit", "metro-stations-hit"],
      });
      if (features.length > 0) {
        map.getCanvas().style.cursor = "pointer";
        const trainF = features.find(
          (f: maplibregl.MapGeoJSONFeature) =>
            f.layer.id === "metro-trains-3d" || f.layer.id === "metro-trains-hit"
        );
        if (trainF?.properties?.tripId) {
          hoveredTrainRef.current = String(trainF.properties.tripId);
          setHoveredStation(null);
          updateFloatingLabel();
          return;
        }
        hoveredTrainRef.current = null;
        updateFloatingLabel();
        const stF = features.find(
          (f: maplibregl.MapGeoJSONFeature) => f.layer.id === "metro-stations-hit"
        );
        if (stF?.properties?.id) {
          const st = stationMap.get(String(stF.properties.id));
          if (st) {
            setHoveredStation({
              name: st.name,
              x: e.point.x,
              y: e.point.y,
            });
            return;
          }
        }
      } else {
        map.getCanvas().style.cursor = "";
        hoveredTrainRef.current = null;
        updateFloatingLabel();
        setHoveredStation(null);
      }
    };

    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = "";
      hoveredTrainRef.current = null;
      setHoveredStation(null);
      updateFloatingLabel();
    };

    const handleCameraMove = () => {
      updateFloatingLabel();
    };

    const canvas = map.getCanvas();
    map.on("style.load", handleStyleLoad);
    map.on("load", handleStyleLoad);
    map.on("error", handleMapError);
    map.on("click", handleClick);
    map.on("mousemove", handleMouseMove);
    map.on("move", handleCameraMove);
    canvas.addEventListener("mouseleave", handleMouseLeave);

    return () => {
      clearFallbackTimer();
      cancelAnimationFrame(rafId);
      loadedRef.current = false;
      map.off("style.load", handleStyleLoad);
      map.off("load", handleStyleLoad);
      map.off("error", handleMapError);
      map.off("click", handleClick);
      map.off("mousemove", handleMouseMove);
      map.off("move", handleCameraMove);
      canvas.removeEventListener("mouseleave", handleMouseLeave);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Toggle 2D / 3D perspective smoothly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (initial3DMountRef.current) {
      initial3DMountRef.current = false;
      return;
    }
    map.easeTo({
      pitch: is3D ? 58 : 0,
      bearing: is3D ? -18 : 0,
      duration: 650,
      essential: true,
    });
  }, [is3D]);

  // Sync line filters & visible stations/trains immediately
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;

    const filter: maplibregl.FilterSpecification = [
      "in",
      ["get", "lineId"],
      ["literal", [...visibleLines]],
    ];
    for (const layerId of ["metro-lines-base", "metro-lines-core"]) {
      if (map.getLayer(layerId)) {
        map.setFilter(layerId, filter);
      }
    }
    const stationSrc = map.getSource("metro-stations") as
      | GeoJSONSource
      | undefined;
    if (stationSrc) {
      stationSrc.setData(buildStationsGeoJson(visibleLines));
    }

    const active = computeActiveTrains(simSecRef.current, visibleLines);
    activeTrainsRef.current = active;

    const train3dSrc = map.getSource("metro-trains-3d") as
      | GeoJSONSource
      | undefined;
    if (train3dSrc) {
      train3dSrc.setData(buildTrains3DGeoJson(active));
    }
    const trainSrc = map.getSource("metro-trains") as GeoJSONSource | undefined;
    if (trainSrc) {
      trainSrc.setData(buildTrainsPointsGeoJson(active));
    }
    onTickRef.current(simSecRef.current, active);
  }, [visibleLines]);

  // Sync selected station highlight
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    if (map.getLayer("metro-stations-selected")) {
      map.setFilter("metro-stations-selected", [
        "==",
        ["get", "id"],
        selectedStationId ?? "",
      ]);
    }
  }, [selectedStationId]);

  // Sync selected train highlight
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    if (map.getLayer("metro-trains-selected")) {
      map.setFilter("metro-trains-selected", [
        "==",
        ["get", "tripId"],
        selectedTrainId ?? "",
      ]);
    }
  }, [selectedTrainId]);

  // Handle imperative flyTo requests
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToRequest) return;
    map.flyTo({
      center: [flyToRequest.lng, flyToRequest.lat],
      zoom: flyToRequest.zoom,
      pitch: is3D ? 56 : 0,
      bearing: is3D ? -18 : 0,
      speed: 1.35,
      curve: 1.25,
      essential: true,
    });
  }, [flyToRequest, is3D]);

  const floatingLine = floatingTrainLabel
    ? lineMap.get(floatingTrainLabel.lineId)
    : null;

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {/* Desktop hover station tooltip */}
      {hoveredStation && !floatingTrainLabel && (
        <div
          className="pointer-events-none absolute z-10 hidden -translate-x-1/2 -translate-y-full rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-medium text-slate-800 shadow-md backdrop-blur-md md:block"
          style={{
            left: hoveredStation.x,
            top: hoveredStation.y - 14,
          }}
        >
          {hoveredStation.name}
        </div>
      )}

      {/* White floating status pill above selected or hovered train */}
      {floatingTrainLabel && (
        <div
          className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-full items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-medium text-slate-800 shadow-md backdrop-blur-md"
          style={{
            left: floatingTrainLabel.x,
            top: floatingTrainLabel.y - 26,
          }}
        >
          <span
            className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold"
            style={{
              backgroundColor: floatingLine?.color ?? "#0f172a",
              color: floatingLine?.textColor ?? "#FFFFFF",
            }}
          >
            {floatingTrainLabel.lineId}
          </span>
          <span className="max-w-[140px] truncate font-semibold text-slate-900">
            {floatingTrainLabel.stationName}
          </span>
          <span className="text-slate-400">·</span>
          <span className="whitespace-nowrap tabular-nums text-slate-600">
            {floatingTrainLabel.subtitle}
          </span>
        </div>
      )}
    </div>
  );
}
