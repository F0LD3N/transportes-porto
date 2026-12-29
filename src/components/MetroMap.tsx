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
  getLocalDaySeconds,
  lineMap,
  lines,
  PORTO_CENTER,
  stationMap,
  stations,
} from "@/lib/metro-engine";
import type {
  ActiveTrain,
  FlyToRequest,
  LineId,
  SpeedMultiplier,
} from "@/types/metro";

interface MetroMapProps {
  visibleLines: Set<LineId>;
  selectedStationId: string | null;
  selectedTrainId: string | null;
  speedMultiplier: SpeedMultiplier;
  flyToRequest: FlyToRequest | null;
  onSelectStation: (stationId: string) => void;
  onSelectTrain: (trainId: string) => void;
  onClearSelection: () => void;
  onTick: (simSec: number, trains: ActiveTrain[]) => void;
}

const OPENFREEMAP_DARK_STYLE = "https://tiles.openfreemap.org/styles/dark";

const FALLBACK_DARK_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    "osm-raster": {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    },
  },
  layers: [
    {
      id: "dark-background",
      type: "background",
      paint: {
        "background-color": "#09090b",
      },
    },
    {
      id: "osm-raster-layer",
      type: "raster",
      source: "osm-raster",
      minzoom: 0,
      maxzoom: 19,
      paint: {
        "raster-saturation": -0.9,
        "raster-brightness-max": 0.32,
        "raster-contrast": 0.25,
      },
    },
  ],
};

const LINE_OFFSETS: Record<LineId, number> = {
  A: -3.2,
  B: -1.9,
  C: -0.6,
  D: 0,
  E: 0.9,
  F: 2.3,
};

function createTrainBadgeImage(
  letter: string,
  color: string,
  textColor: string
): ImageData {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const cx = size / 2;
  const cy = size / 2;

  // Soft outer glow
  const glow = ctx.createRadialGradient(cx, cy, 14, cx, cy, 31);
  glow.addColorStop(0, `${color}CC`);
  glow.addColorStop(0.65, `${color}55`);
  glow.addColorStop(1, `${color}00`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 31, 0, Math.PI * 2);
  ctx.fill();

  // Dark backing ring for crisp contrast against dark tiles and colored lines
  ctx.fillStyle = "#09090b";
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fill();

  // White border
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(cx, cy, 20.5, 0, Math.PI * 2);
  ctx.fill();

  // Colored circle fill
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, 17, 0, Math.PI * 2);
  ctx.fill();

  // Bold letter
  ctx.fillStyle = textColor;
  ctx.font = "800 22px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, cx, cy + 1);

  return ctx.getImageData(0, 0, size, size);
}

function createTrainArrowImage(color: string): ImageData {
  const size = 80;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const cx = size / 2;

  // Directional pointer above the center badge pointing North (bearing 0)
  ctx.beginPath();
  ctx.moveTo(cx, 6);
  ctx.lineTo(cx + 10, 22);
  ctx.lineTo(cx, 18);
  ctx.lineTo(cx - 10, 22);
  ctx.closePath();

  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#FFFFFF";
  ctx.stroke();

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
        const color = lineMap.get(activeLine)?.color ?? "#a1a1aa";
        return {
          type: "Feature",
          properties: {
            id: st.id,
            name: st.name,
            isHub: st.isHub ? 1 : 0,
            color: st.isHub ? "#18181b" : color,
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
          color: line?.color ?? "#FFFFFF",
          badgeIcon: `train-badge-${tr.lineId}`,
          arrowIcon: `train-arrow-${tr.lineId}`,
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

export default function MetroMap({
  visibleLines,
  selectedStationId,
  selectedTrainId,
  speedMultiplier,
  flyToRequest,
  onSelectStation,
  onSelectTrain,
  onClearSelection,
  onTick,
}: MetroMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loadedRef = useRef(false);

  const visibleLinesRef = useRef(visibleLines);
  const speedRef = useRef(speedMultiplier);
  const selectedStationRef = useRef(selectedStationId);
  const selectedTrainRef = useRef(selectedTrainId);
  const simSecRef = useRef<number>(0);
  const onTickRef = useRef(onTick);
  const onSelectStationRef = useRef(onSelectStation);
  const onSelectTrainRef = useRef(onSelectTrain);
  const onClearSelectionRef = useRef(onClearSelection);

  const [hoveredStation, setHoveredStation] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    visibleLinesRef.current = visibleLines;
  }, [visibleLines]);
  useEffect(() => {
    speedRef.current = speedMultiplier;
  }, [speedMultiplier]);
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

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OPENFREEMAP_DARK_STYLE,
      center: [PORTO_CENTER.lng, PORTO_CENTER.lat],
      zoom: PORTO_CENTER.zoom,
      minZoom: 9.5,
      maxZoom: 17.5,
      pitchWithRotate: false,
      dragRotate: false,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      "bottom-left"
    );

    mapRef.current = map;

    let rafId = 0;
    let rafStarted = false;
    let fallbackApplied = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let lastFrameMs = performance.now();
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
        map.setStyle(FALLBACK_DARK_STYLE);
      } catch {
        // Ignore if map was already removed
      }
    };

    const animate = (nowMs: number) => {
      const deltaMs = Math.min(100, Math.max(0, nowMs - lastFrameMs));
      lastFrameMs = nowMs;

      simSecRef.current =
        (simSecRef.current + (deltaMs / 1000) * speedRef.current) % 86400;

      const activeTrains = computeActiveTrains(
        simSecRef.current,
        visibleLinesRef.current
      );

      if (loadedRef.current) {
        const src = map.getSource("metro-trains") as GeoJSONSource | undefined;
        if (src) {
          src.setData(buildTrainsGeoJson(activeTrains));
        }
      }

      if (nowMs - lastReactTickMs >= 280) {
        lastReactTickMs = nowMs;
        onTickRef.current(simSecRef.current, activeTrains);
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
        const arrowId = `train-arrow-${line.id}`;
        if (!map.hasImage(arrowId)) {
          map.addImage(arrowId, createTrainArrowImage(line.color), {
            pixelRatio: 2,
          });
        }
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

      if (!map.getLayer("metro-lines-glow")) {
        map.addLayer({
          id: "metro-lines-glow",
          type: "line",
          source: "metro-lines",
          filter: activeFilter,
          layout: {
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": ["get", "color"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5, 14, 12],
            "line-opacity": 0.22,
            "line-blur": 4,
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
            "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.2, 14, 4.2],
            "line-opacity": 0.92,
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

      // Invisible enlarged hit target for comfortable mobile touch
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
            "circle-color": "#38bdf8",
            "circle-opacity": 0.28,
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#FFFFFF",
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
              "case",
              ["==", ["get", "isHub"], 1],
              ["interpolate", ["linear"], ["zoom"], 10, 4.8, 14, 7.5],
              ["interpolate", ["linear"], ["zoom"], 10, 3.2, 14, 5.2],
            ],
            "circle-color": "#FFFFFF",
            "circle-stroke-width": 1.6,
            "circle-stroke-color": "#09090b",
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
              "case",
              ["==", ["get", "isHub"], 1],
              ["interpolate", ["linear"], ["zoom"], 10, 2.5, 14, 4.2],
              ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 2.7],
            ],
            "circle-color": ["get", "color"],
          },
        });
      }

      // Trains source & layers
      const initialTrains = computeActiveTrains(
        simSecRef.current,
        visibleLinesRef.current
      );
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
            "circle-opacity": 0.3,
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#FFFFFF",
          },
        });
      }

      if (!map.getLayer("metro-trains-arrow")) {
        map.addLayer({
          id: "metro-trains-arrow",
          type: "symbol",
          source: "metro-trains",
          layout: {
            "icon-image": ["get", "arrowIcon"],
            "icon-size": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              0.78,
              14,
              1.05,
            ],
            "icon-rotate": ["get", "bearing"],
            "icon-rotation-alignment": "map",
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
              0.72,
              14,
              0.96,
            ],
            "icon-rotation-alignment": "viewport",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });
      }

      loadedRef.current = true;
      onTickRef.current(simSecRef.current, initialTrains);

      if (!rafStarted) {
        rafStarted = true;
        lastFrameMs = performance.now();
        rafId = requestAnimationFrame(animate);
      }
    };

    const handleStyleLoad = () => {
      ensureMetroLayers();
    };

    const handleMapError = () => {
      if (!loadedRef.current) {
        applyFallbackStyle();
      }
    };

    // Fallback to OSM darkened raster tiles if remote OpenFreeMap style takes > 3.5s
    fallbackTimer = setTimeout(() => {
      if (!loadedRef.current) {
        applyFallbackStyle();
      }
    }, 3500);

    map.on("style.load", handleStyleLoad);
    map.on("load", handleStyleLoad);
    map.on("error", handleMapError);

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
        if (trainF) {
          setHoveredStation(null);
          return;
        }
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
        setHoveredStation(null);
      }
    };

    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = "";
      setHoveredStation(null);
    };

    const canvas = map.getCanvas();
    map.on("click", handleClick);
    map.on("mousemove", handleMouseMove);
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
      canvas.removeEventListener("mouseleave", handleMouseLeave);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Sync line filters & visible stations
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;

    const filter: maplibregl.FilterSpecification = [
      "in",
      ["get", "lineId"],
      ["literal", [...visibleLines]],
    ];
    if (map.getLayer("metro-lines-glow")) {
      map.setFilter("metro-lines-glow", filter);
    }
    if (map.getLayer("metro-lines-core")) {
      map.setFilter("metro-lines-core", filter);
    }
    const stationSrc = map.getSource("metro-stations") as
      | GeoJSONSource
      | undefined;
    if (stationSrc) {
      stationSrc.setData(buildStationsGeoJson(visibleLines));
    }
    const trainSrc = map.getSource("metro-trains") as GeoJSONSource | undefined;
    const active = computeActiveTrains(simSecRef.current, visibleLines);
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
      speed: 1.35,
      curve: 1.25,
      essential: true,
    });
  }, [flyToRequest]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {hoveredStation && (
        <div
          className="pointer-events-none absolute z-10 hidden -translate-x-1/2 -translate-y-full rounded-lg border border-white/15 bg-zinc-950/90 px-2.5 py-1 text-xs font-medium text-zinc-100 shadow-lg backdrop-blur-md md:block"
          style={{
            left: hoveredStation.x,
            top: hoveredStation.y - 14,
          }}
        >
          {hoveredStation.name}
        </div>
      )}
    </div>
  );
}
