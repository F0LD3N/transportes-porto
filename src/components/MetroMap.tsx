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

function adjustHexBrightness(hex: string, amount: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return hex;
  const r = Math.max(0, Math.min(255, parseInt(clean.slice(0, 2), 16) + amount));
  const g = Math.max(0, Math.min(255, parseInt(clean.slice(2, 4), 16) + amount));
  const b = Math.max(0, Math.min(255, parseInt(clean.slice(4, 6), 16) + amount));
  return `rgb(${r}, ${g}, ${b})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Generates an elongated 3D-styled articulated metro train sprite pointing North (bearing 0).
 */
function createTrain3DImage(color: string): ImageData {
  const width = 64;
  const height = 128;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;

  const lightRoof = adjustHexBrightness(color, 44);
  const darkSide = adjustHexBrightness(color, -45);

  const cx = width / 2;
  const bodyW = 28;
  const x = cx - bodyW / 2;

  // Soft ground shadow shifted slightly to suggest 3D elevation
  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
  ctx.filter = "blur(4px)";
  drawRoundedRect(ctx, x + 5, 16, bodyW, 98, 9);
  ctx.fill();
  ctx.restore();

  // Rear carriage base (3D side wall)
  ctx.fillStyle = darkSide;
  drawRoundedRect(ctx, x, 70, bodyW, 44, 8);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Rear carriage roof highlight
  ctx.fillStyle = color;
  drawRoundedRect(ctx, x + 2, 70, bodyW - 4, 38, 6);
  ctx.fill();
  ctx.fillStyle = lightRoof;
  drawRoundedRect(ctx, x + 6, 76, bodyW - 12, 26, 4);
  ctx.fill();

  // Articulated dark bellows joint
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(x + 4, 62, bodyW - 8, 10);

  // Front carriage base (3D side wall)
  ctx.fillStyle = darkSide;
  drawRoundedRect(ctx, x, 14, bodyW, 50, 9);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Front carriage upper body
  ctx.fillStyle = color;
  drawRoundedRect(ctx, x + 2, 14, bodyW - 4, 44, 7);
  ctx.fill();

  // Lighter 3D roof strip
  ctx.fillStyle = lightRoof;
  drawRoundedRect(ctx, x + 6, 26, bodyW - 12, 28, 4);
  ctx.fill();

  // Small dark roof pantograph/AC unit detail
  ctx.fillStyle = "rgba(15, 23, 42, 0.25)";
  drawRoundedRect(ctx, x + 9, 34, bodyW - 18, 11, 2);
  ctx.fill();

  // Front windshield
  ctx.fillStyle = "#0f172a";
  drawRoundedRect(ctx, x + 5, 16, bodyW - 10, 9, 3);
  ctx.fill();

  // Subtle windshield reflection
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  drawRoundedRect(ctx, x + 7, 17, 7, 3, 1);
  ctx.fill();

  // Tiny warm headlights at the very front
  ctx.fillStyle = "#fef08a";
  ctx.beginPath();
  ctx.arc(x + 7, 15, 1.8, 0, Math.PI * 2);
  ctx.arc(x + bodyW - 7, 15, 1.8, 0, Math.PI * 2);
  ctx.fill();

  return ctx.getImageData(0, 0, width, height);
}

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

  // Soft shadow ring for legibility over light map
  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
  ctx.filter = "blur(3px)";
  ctx.beginPath();
  ctx.arc(cx, cy + 2, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp white border
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.fill();

  // Line color fill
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
      .map((st) => {
        const activeLine =
          st.lines.find((l) => visibleLines.has(l)) ?? st.lines[0];
        const color = lineMap.get(activeLine)?.color ?? "#64748b";
        return {
          type: "Feature",
          properties: {
            id: st.id,
            name: st.name,
            isHub: st.isHub ? 1 : 0,
            color: st.isHub ? "#0f172a" : color,
          },
          geometry: {
            type: "Point",
            coordinates: [st.lng, st.lat],
          },
        };
      }),
  };
}

function buildTrainsGeoJson(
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
          bearing: tr.bearing,
          color: line?.color ?? "#0f172a",
          trainIcon: `train-3d-${tr.lineId}`,
          badgeIcon: `train-badge-${tr.lineId}`,
          status: tr.status,
        },
        geometry: {
          type: "Point",
          coordinates: [tr.lng, tr.lat],
        },
      };
    }),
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
      simSecRef.current = getLocalDaySeconds();

      const activeTrains = computeActiveTrains(
        simSecRef.current,
        visibleLinesRef.current
      );
      activeTrainsRef.current = activeTrains;

      if (loadedRef.current) {
        const src = map.getSource("metro-trains") as GeoJSONSource | undefined;
        if (src) {
          src.setData(buildTrainsGeoJson(activeTrains));
        }
      }

      if (nowMs - lastReactTickMs >= 280) {
        lastReactTickMs = nowMs;
        onTickRef.current(simSecRef.current, activeTrains);
        updateFloatingLabel();
      }

      rafId = requestAnimationFrame(animate);
    };

    const ensureMetroLayers = () => {
      clearFallbackTimer();

      // Register 3D articulated train body & floating badge sprites
      for (const line of lines) {
        const bodyId = `train-3d-${line.id}`;
        if (!map.hasImage(bodyId)) {
          map.addImage(bodyId, createTrain3DImage(line.color), {
            pixelRatio: 2,
          });
        }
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
              0.68,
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

      if (!map.getLayer("metro-lines-shadow")) {
        map.addLayer({
          id: "metro-lines-shadow",
          type: "line",
          source: "metro-lines",
          filter: activeFilter,
          layout: {
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": "#0f172a",
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5.2, 14, 11],
            "line-opacity": 0.14,
            "line-blur": 3,
            "line-offset": ["get", "offset"],
          },
        });
      }

      if (!map.getLayer("metro-lines-casing")) {
        map.addLayer({
          id: "metro-lines-casing",
          type: "line",
          source: "metro-lines",
          filter: activeFilter,
          layout: {
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": "#FFFFFF",
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4.2, 14, 7.6],
            "line-opacity": 0.92,
            "line-offset": ["get", "offset"],
          },
        });
      }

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
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.5, 14, 4.6],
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
              ["case", ["==", ["get", "isHub"], 1], 5.0, 3.4],
              14,
              ["case", ["==", ["get", "isHub"], 1], 7.8, 5.4],
            ],
            "circle-color": "#FFFFFF",
            "circle-stroke-width": 1.8,
            "circle-stroke-color": "#0f172a",
          },
        });
      }

      if (!map.getLayer("metro-stations-inner")) {
        map.addLayer({
          id: "metro-stations-inner",
          type: "circle",
          source: "metro-stations",
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              ["case", ["==", ["get", "isHub"], 1], 2.5, 1.6],
              14,
              ["case", ["==", ["get", "isHub"], 1], 4.2, 2.8],
            ],
            "circle-color": ["get", "color"],
          },
        });
      }

      // Trains source & 3D layers
      const initialTrains = computeActiveTrains(
        simSecRef.current,
        visibleLinesRef.current
      );
      activeTrainsRef.current = initialTrains;

      if (!map.getSource("metro-trains")) {
        map.addSource("metro-trains", {
          type: "geojson",
          data: buildTrainsGeoJson(initialTrains),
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
            "circle-opacity": 0.24,
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#0f172a",
          },
        });
      }

      if (!map.getLayer("metro-trains-body")) {
        map.addLayer({
          id: "metro-trains-body",
          type: "symbol",
          source: "metro-trains",
          layout: {
            "icon-image": ["get", "trainIcon"],
            "icon-size": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              0.68,
              13,
              0.88,
              16,
              1.18,
            ],
            "icon-rotate": ["get", "bearing"],
            "icon-rotation-alignment": "map",
            "icon-pitch-alignment": "map",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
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
            "icon-offset": [0, -18],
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
        layers: ["metro-trains-hit", "metro-stations-hit"],
      });

      const trainFeature = features.find(
        (f: maplibregl.MapGeoJSONFeature) => f.layer.id === "metro-trains-hit"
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
        layers: ["metro-trains-hit", "metro-stations-hit"],
      });
      if (features.length > 0) {
        map.getCanvas().style.cursor = "pointer";
        const trainF = features.find(
          (f: maplibregl.MapGeoJSONFeature) => f.layer.id === "metro-trains-hit"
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

  // Sync line filters & visible stations
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;

    const filter: maplibregl.FilterSpecification = [
      "in",
      ["get", "lineId"],
      ["literal", [...visibleLines]],
    ];
    for (const layerId of [
      "metro-lines-shadow",
      "metro-lines-casing",
      "metro-lines-core",
    ]) {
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
    const trainSrc = map.getSource("metro-trains") as GeoJSONSource | undefined;
    const active = computeActiveTrains(simSecRef.current, visibleLines);
    activeTrainsRef.current = active;
    if (trainSrc) {
      trainSrc.setData(buildTrainsGeoJson(active));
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
          className="pointer-events-none absolute z-10 hidden -translate-x-1/2 -translate-y-full rounded-full border border-black/8 bg-white/92 px-3 py-1 text-xs font-semibold text-slate-900 shadow-md backdrop-blur-md md:block"
          style={{
            left: hoveredStation.x,
            top: hoveredStation.y - 14,
          }}
        >
          {hoveredStation.name}
        </div>
      )}

      {/* Floating pill above selected or hovered train */}
      {floatingTrainLabel && (
        <div
          className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-full items-center gap-2 rounded-full border border-black/8 bg-white/94 py-1 pr-3 pl-1 text-xs shadow-lg backdrop-blur-md"
          style={{
            left: floatingTrainLabel.x,
            top: floatingTrainLabel.y - 34,
          }}
        >
          <span
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold"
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
          <span className="whitespace-nowrap font-medium text-slate-600 tabular-nums">
            {floatingTrainLabel.subtitle}
          </span>
        </div>
      )}
    </div>
  );
}
