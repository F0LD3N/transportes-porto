"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
  GeoJSONSource,
  MapLayerMouseEvent,
  StyleSpecification,
} from "maplibre-gl";
import * as THREE from "three";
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
import {
  allStcpStops,
  computeSimulatedStcpVehicles,
  mapLiveStcpVehicles,
  stcpLineMap,
  stcpLines,
  stcpStopMap,
} from "@/lib/stcp-engine";
import { createMetroTrainFactory } from "@/lib/metro-3d-model";
import { createStcpBusFactory } from "@/lib/stcp-3d-model";
import {
  ALL_LINE_IDS,
  type ActiveTrain,
  type FitBoundsRequest,
  type FlyToRequest,
  type LineId,
} from "@/types/metro";
import {
  STCP_GROUPS,
  type RawLiveStcpVehicle,
  type StcpDataSource,
  type StcpGroupId,
  type StcpVehicle,
  type TransitMode,
} from "@/types/stcp";

interface MetroMapProps {
  mode: TransitMode;
  visibleLines: Set<LineId>;
  visibleStcpLines: Set<string>;
  liveStcpVehicles: RawLiveStcpVehicle[];
  stcpFetchedAtMs: number;
  stcpSource: StcpDataSource;
  selectedStationId: string | null;
  selectedTrainId: string | null;
  selectedStcpVehicleId: string | null;
  selectedStcpStopId: string | null;
  followingVehicleId: string | null;
  is3D: boolean;
  flyToRequest: FlyToRequest | null;
  fitBoundsRequest: FitBoundsRequest | null;
  onSelectStation: (stationId: string) => void;
  onSelectTrain: (trainId: string) => void;
  onSelectStcpVehicle: (vehicleId: string) => void;
  onSelectStcpStop: (stopId: string) => void;
  onStopFollowing: () => void;
  onClearSelection: () => void;
  onTick: (simSec: number, trains: ActiveTrain[]) => void;
  onStcpTick: (
    simSec: number,
    vehicles: StcpVehicle[],
    effectiveSource: StcpDataSource
  ) => void;
}

const OPENFREEMAP_LIGHT_STYLE = "https://tiles.openfreemap.org/styles/positron";

const FALLBACK_LIGHT_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [
    {
      id: "light-bg",
      type: "background",
      paint: { "background-color": "#eef2f6" },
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

const METRO_LAYER_IDS = [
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

const STCP_LAYER_IDS = [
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

  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
  ctx.filter = "blur(3px)";
  ctx.beginPath();
  ctx.arc(cx, cy + 2, 18.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(cx, cy, 18.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, 14.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.font = "800 19px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, cx, cy + 1);

  return ctx.getImageData(0, 0, size, size);
}

function createStcpBadgeImage(
  lineId: string,
  color: string,
  textColor: string
): ImageData {
  const width = 76;
  const height = 44;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;

  const rx = 17;
  const bx = 6;
  const by = 5;
  const bw = width - 12;
  const bh = height - 10;

  const pill = (x: number, y: number, w: number, h: number, r: number) => {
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
  };

  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.25)";
  ctx.filter = "blur(2.5px)";
  pill(bx, by + 2, bw, bh, rx);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#FFFFFF";
  pill(bx, by, bw, bh, rx);
  ctx.fill();

  ctx.fillStyle = color;
  pill(bx + 3, by + 3, bw - 6, bh - 6, rx - 3);
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.font = "800 18px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(lineId, width / 2, height / 2 + 1);

  return ctx.getImageData(0, 0, width, height);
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
      geometry: { type: "LineString", coordinates: line.shape },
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
        properties: { id: st.id, name: st.name, isHub: st.isHub ? 1 : 0 },
        geometry: { type: "Point", coordinates: [st.lng, st.lat] },
      })),
  };
}

function buildTrainsPointsGeoJson(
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

function buildStcpLinesGeoJson(): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  for (const line of stcpLines) {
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
  return {
    type: "FeatureCollection",
    features,
  };
}

function buildStcpStopsGeoJson(
  visibleStcpLines: Set<string>
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: allStcpStops
      .filter((st) => st.lines.some((l) => visibleStcpLines.has(l)))
      .map((st) => ({
        type: "Feature",
        properties: { id: st.id, name: st.name },
        geometry: { type: "Point", coordinates: [st.lng, st.lat] },
      })),
  };
}

function buildStcpVehiclesGeoJson(
  vehicles: StcpVehicle[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: vehicles.map((v) => ({
      type: "Feature",
      properties: {
        vehicleId: v.id,
        lineId: v.lineId,
        color: stcpLineMap.get(v.lineId)?.color ?? "#0072CE",
        badgeIcon: `stcp-badge-${v.lineId}`,
      },
      geometry: { type: "Point", coordinates: [v.lng, v.lat] },
    })),
  };
}

interface FloatingLabel {
  id: string;
  badgeText: string;
  badgeBg: string;
  badgeColor: string;
  stationName: string;
  subtitle: string;
  x: number;
  y: number;
  isPill: boolean;
}

export default function MetroMap({
  mode,
  visibleLines,
  visibleStcpLines,
  liveStcpVehicles,
  stcpFetchedAtMs,
  stcpSource,
  selectedStationId,
  selectedTrainId,
  selectedStcpVehicleId,
  selectedStcpStopId,
  followingVehicleId,
  is3D,
  flyToRequest,
  fitBoundsRequest,
  onSelectStation,
  onSelectTrain,
  onSelectStcpVehicle,
  onSelectStcpStop,
  onStopFollowing,
  onClearSelection,
  onTick,
  onStcpTick,
}: MetroMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const loadedRef = useRef(false);
  const initial3DMountRef = useRef(true);

  const modeRef = useRef(mode);
  const visibleLinesRef = useRef(visibleLines);
  const visibleStcpLinesRef = useRef(visibleStcpLines);
  const liveStcpVehiclesRef = useRef(liveStcpVehicles);
  const stcpFetchedAtMsRef = useRef(stcpFetchedAtMs);
  const stcpSourceRef = useRef(stcpSource);
  const selectedStationRef = useRef(selectedStationId);
  const selectedTrainRef = useRef(selectedTrainId);
  const selectedStcpVehicleRef = useRef(selectedStcpVehicleId);
  const followingVehicleIdRef = useRef(followingVehicleId);
  const followReadyAtRef = useRef<number>(0);
  const lastFollowEaseMsRef = useRef<number>(0);
  const hoveredVehicleRef = useRef<string | null>(null);
  const simSecRef = useRef<number>(0);
  const activeTrainsRef = useRef<ActiveTrain[]>([]);
  const activeStcpRef = useRef<StcpVehicle[]>([]);

  const onTickRef = useRef(onTick);
  const onStcpTickRef = useRef(onStcpTick);
  const onSelectStationRef = useRef(onSelectStation);
  const onSelectTrainRef = useRef(onSelectTrain);
  const onSelectStcpVehicleRef = useRef(onSelectStcpVehicle);
  const onSelectStcpStopRef = useRef(onSelectStcpStop);
  const onStopFollowingRef = useRef(onStopFollowing);
  const onClearSelectionRef = useRef(onClearSelection);

  const [hoveredStopName, setHoveredStopName] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const [floatingLabel, setFloatingLabel] = useState<FloatingLabel | null>(null);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    visibleLinesRef.current = visibleLines;
  }, [visibleLines]);
  useEffect(() => {
    visibleStcpLinesRef.current = visibleStcpLines;
  }, [visibleStcpLines]);
  useEffect(() => {
    liveStcpVehiclesRef.current = liveStcpVehicles;
  }, [liveStcpVehicles]);
  useEffect(() => {
    stcpFetchedAtMsRef.current = stcpFetchedAtMs;
  }, [stcpFetchedAtMs]);
  useEffect(() => {
    stcpSourceRef.current = stcpSource;
  }, [stcpSource]);
  useEffect(() => {
    selectedStationRef.current = selectedStationId;
  }, [selectedStationId]);
  useEffect(() => {
    selectedTrainRef.current = selectedTrainId;
  }, [selectedTrainId]);
  useEffect(() => {
    selectedStcpVehicleRef.current = selectedStcpVehicleId;
  }, [selectedStcpVehicleId]);
  useEffect(() => {
    if (followingVehicleId && followingVehicleId !== followingVehicleIdRef.current) {
      followReadyAtRef.current = performance.now() + 950;
    }
    followingVehicleIdRef.current = followingVehicleId;
  }, [followingVehicleId]);
  useEffect(() => {
    onStopFollowingRef.current = onStopFollowing;
  }, [onStopFollowing]);
  useEffect(() => {
    onTickRef.current = onTick;
  }, [onTick]);
  useEffect(() => {
    onStcpTickRef.current = onStcpTick;
  }, [onStcpTick]);
  useEffect(() => {
    onSelectStationRef.current = onSelectStation;
  }, [onSelectStation]);
  useEffect(() => {
    onSelectTrainRef.current = onSelectTrain;
  }, [onSelectTrain]);
  useEffect(() => {
    onSelectStcpVehicleRef.current = onSelectStcpVehicle;
  }, [onSelectStcpVehicle]);
  useEffect(() => {
    onSelectStcpStopRef.current = onSelectStcpStop;
  }, [onSelectStcpStop]);
  useEffect(() => {
    onClearSelectionRef.current = onClearSelection;
  }, [onClearSelection]);

  const computeCurrentStcp = (
    sec: number,
    nowWallMs: number
  ): {
    vehicles: StcpVehicle[];
    effectiveSource: StcpDataSource;
  } => {
    if (
      stcpSourceRef.current === "live_gps" &&
      liveStcpVehiclesRef.current.length > 0
    ) {
      const elapsedSec =
        stcpFetchedAtMsRef.current > 0
          ? Math.max(0, (nowWallMs - stcpFetchedAtMsRef.current) / 1000)
          : 0;
      const mapped = mapLiveStcpVehicles(
        liveStcpVehiclesRef.current,
        visibleStcpLinesRef.current,
        elapsedSec
      );
      if (mapped.length > 0) {
        return { vehicles: mapped, effectiveSource: "live_gps" };
      }
      return {
        vehicles: computeSimulatedStcpVehicles(sec, visibleStcpLinesRef.current),
        effectiveSource: "schedule_sim",
      };
    }
    return {
      vehicles: computeSimulatedStcpVehicles(sec, visibleStcpLinesRef.current),
      effectiveSource: "schedule_sim",
    };
  };

  // Initialize MapLibre + pooled Three.js CustomLayer (Metro + STCP)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    simSecRef.current = getLocalDaySeconds();
    maplibregl.setWorkerUrl("/maplibre-gl-worker.js");

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OPENFREEMAP_LIGHT_STYLE,
      center: [PORTO_CENTER.lng, PORTO_CENTER.lat],
      zoom: PORTO_CENTER.zoom,
      pitch: 56,
      bearing: -15,
      minZoom: 10.5,
      maxZoom: 17.8,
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

    const origin = maplibregl.MercatorCoordinate.fromLngLat(
      [PORTO_CENTER.lng, PORTO_CENTER.lat],
      0
    );
    const meterScale = origin.meterInMercatorCoordinateUnits();
    const rotationX = new THREE.Matrix4().makeRotationAxis(
      new THREE.Vector3(1, 0, 0),
      Math.PI / 2
    );
    const originMatrix = new THREE.Matrix4()
      .makeTranslation(origin.x, origin.y, origin.z)
      .scale(new THREE.Vector3(meterScale, -meterScale, meterScale))
      .multiply(rotationX);

    const createThreeTransitLayer = (): CustomLayerInterface => {
      let camera: THREE.Camera | null = null;
      let scene: THREE.Scene | null = null;
      let renderer: THREE.WebGLRenderer | null = null;
      let trainFactory: ReturnType<typeof createMetroTrainFactory> | null =
        null;
      let busFactory: ReturnType<typeof createStcpBusFactory> | null = null;
      let metroGroup: THREE.Group | null = null;
      let stcpGroup: THREE.Group | null = null;

      const projMatrix = new THREE.Matrix4();
      const trainPools = new Map<LineId, THREE.Group[]>();
      const trainUsed = new Map<LineId, number>();
      const busPools = new Map<StcpGroupId, THREE.Group[]>();
      const busUsed = new Map<StcpGroupId, number>();

      for (const id of ALL_LINE_IDS) {
        trainPools.set(id, []);
        trainUsed.set(id, 0);
      }
      for (const g of STCP_GROUPS) {
        busPools.set(g.id, []);
        busUsed.set(g.id, 0);
      }

      return {
        id: "transit-3d-models",
        type: "custom",
        renderingMode: "3d",

        onAdd(m, gl) {
          camera = new THREE.Camera();
          scene = new THREE.Scene();

          metroGroup = new THREE.Group();
          scene.add(metroGroup);

          stcpGroup = new THREE.Group();
          scene.add(stcpGroup);

          trainFactory = createMetroTrainFactory();
          busFactory = createStcpBusFactory();

          const ambient = new THREE.AmbientLight(0xffffff, 1.05);
          scene.add(ambient);

          const sun = new THREE.DirectionalLight(0xffffff, 1.0);
          sun.position.set(80, 140, -60);
          scene.add(sun);

          const fill = new THREE.DirectionalLight(0xe2e8f0, 0.5);
          fill.position.set(-70, 90, 70);
          scene.add(fill);

          renderer = new THREE.WebGLRenderer({
            canvas: m.getCanvas(),
            context: gl,
            antialias: true,
          });
          renderer.autoClear = false;
        },

        render(_gl, args: CustomRenderMethodInput) {
          if (
            !renderer ||
            !scene ||
            !camera ||
            !trainFactory ||
            !busFactory ||
            !metroGroup ||
            !stcpGroup
          ) {
            return;
          }

          const rawMatrix = args.defaultProjectionData?.mainMatrix;
          if (!rawMatrix) return;

          projMatrix.fromArray(rawMatrix);
          camera.projectionMatrix.copy(projMatrix).multiply(originMatrix);

          const zoom = map.getZoom();

          if (modeRef.current === "metro") {
            metroGroup.visible = true;
            stcpGroup.visible = false;

            for (const id of ALL_LINE_IDS) trainUsed.set(id, 0);

            const visualScale = Math.max(
              3.2,
              Math.min(8.4, Math.pow(2, (15.6 - zoom) * 0.45) * 1.85)
            );

            const trains = activeTrainsRef.current;
            for (let i = 0; i < trains.length; i++) {
              const tr = trains[i];
              const pool = trainPools.get(tr.lineId);
              if (!pool) continue;

              const idx = trainUsed.get(tr.lineId) ?? 0;
              trainUsed.set(tr.lineId, idx + 1);

              let mesh = pool[idx];
              if (!mesh) {
                const color = lineMap.get(tr.lineId)?.color ?? "#0072CE";
                mesh = trainFactory.createTrainMesh(tr.lineId, color);
                pool.push(mesh);
                metroGroup.add(mesh);
              }

              const mc = maplibregl.MercatorCoordinate.fromLngLat(
                [tr.lng, tr.lat],
                0
              );
              mesh.position.set(
                (mc.x - origin.x) / meterScale,
                0,
                (mc.y - origin.y) / meterScale
              );
              mesh.rotation.y = -(tr.bearing * Math.PI) / 180;
              mesh.scale.setScalar(visualScale);
              mesh.visible = true;
            }

            for (const id of ALL_LINE_IDS) {
              const pool = trainPools.get(id);
              const used = trainUsed.get(id) ?? 0;
              if (!pool) continue;
              for (let j = used; j < pool.length; j++) {
                pool[j].visible = false;
              }
            }
          } else {
            metroGroup.visible = false;
            stcpGroup.visible = true;

            for (const g of STCP_GROUPS) busUsed.set(g.id, 0);

            const busScale = Math.max(
              3.6,
              Math.min(9.2, Math.pow(2, (15.5 - zoom) * 0.45) * 2.1)
            );

            const buses = activeStcpRef.current;
            for (let i = 0; i < buses.length; i++) {
              const b = buses[i];
              const pool = busPools.get(b.groupId);
              if (!pool) continue;

              const idx = busUsed.get(b.groupId) ?? 0;
              busUsed.set(b.groupId, idx + 1);

              let mesh = pool[idx];
              if (!mesh) {
                const color = stcpLineMap.get(b.lineId)?.color ?? "#0072CE";
                mesh = busFactory.createBusMesh(b.groupId, color);
                pool.push(mesh);
                stcpGroup.add(mesh);
              }

              const mc = maplibregl.MercatorCoordinate.fromLngLat(
                [b.lng, b.lat],
                0
              );
              mesh.position.set(
                (mc.x - origin.x) / meterScale,
                0,
                (mc.y - origin.y) / meterScale
              );
              mesh.rotation.y = -(b.bearing * Math.PI) / 180;
              mesh.scale.setScalar(busScale);
              mesh.visible = true;
            }

            for (const g of STCP_GROUPS) {
              const pool = busPools.get(g.id);
              const used = busUsed.get(g.id) ?? 0;
              if (!pool) continue;
              for (let j = used; j < pool.length; j++) {
                pool[j].visible = false;
              }
            }
          }

          renderer.resetState();
          renderer.render(scene, camera);
          map.triggerRepaint();
        },

        onRemove() {
          if (trainFactory) {
            trainFactory.dispose();
            trainFactory = null;
          }
          if (busFactory) {
            busFactory.dispose();
            busFactory = null;
          }
          if (renderer) {
            renderer.dispose();
            renderer = null;
          }
          scene = null;
          camera = null;
          metroGroup = null;
          stcpGroup = null;
          for (const id of ALL_LINE_IDS) trainPools.set(id, []);
          for (const g of STCP_GROUPS) busPools.set(g.id, []);
        },
      };
    };

    let rafId = 0;
    let rafStarted = false;
    let fallbackApplied = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let lastPointUpdateMs = 0;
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
        // Ignore if map was removed
      }
    };

    const updateFloatingLabel = () => {
      if (modeRef.current === "metro") {
        const targetId = selectedTrainRef.current ?? hoveredVehicleRef.current;
        if (!targetId) {
          setFloatingLabel(null);
          return;
        }
        const tr = activeTrainsRef.current.find((t) => t.tripId === targetId);
        if (!tr) {
          setFloatingLabel(null);
          return;
        }
        const line = lineMap.get(tr.lineId);
        const pt = map.project([tr.lng, tr.lat]);
        setFloatingLabel({
          id: tr.tripId,
          badgeText: tr.lineId,
          badgeBg: line?.color ?? "#0f172a",
          badgeColor: line?.textColor ?? "#FFFFFF",
          stationName:
            tr.status === "stopped" ? tr.fromStationName : tr.toStationName,
          subtitle:
            tr.status === "stopped"
              ? "na estação"
              : formatDistance(tr.distanceToNextM),
          x: pt.x,
          y: pt.y,
          isPill: false,
        });
      } else {
        const targetId =
          selectedStcpVehicleRef.current ?? hoveredVehicleRef.current;
        if (!targetId) {
          setFloatingLabel(null);
          return;
        }
        const v = activeStcpRef.current.find((b) => b.id === targetId);
        if (!v) {
          setFloatingLabel(null);
          return;
        }
        const line = stcpLineMap.get(v.lineId);
        const pt = map.project([v.lng, v.lat]);
        setFloatingLabel({
          id: v.id,
          badgeText: v.lineId,
          badgeBg: line?.color ?? "#0072CE",
          badgeColor: line?.textColor ?? "#FFFFFF",
          stationName:
            v.status === "stopped" ? v.fromStopName : v.toStopName,
          subtitle:
            v.status === "stopped"
              ? "na paragem"
              : formatDistance(v.distanceToNextM),
          x: pt.x,
          y: pt.y,
          isPill: true,
        });
      }
    };

    const animate = (nowMs: number) => {
      simSecRef.current = getLocalDaySeconds();
      const nowWallMs = Date.now();

      if (modeRef.current === "metro") {
        const activeTrains = computeActiveTrains(
          simSecRef.current,
          visibleLinesRef.current
        );
        activeTrainsRef.current = activeTrains;

        if (loadedRef.current && nowMs - lastPointUpdateMs >= 33) {
          lastPointUpdateMs = nowMs;
          const srcPts = map.getSource("metro-trains") as
            | GeoJSONSource
            | undefined;
          if (srcPts) srcPts.setData(buildTrainsPointsGeoJson(activeTrains));
        }

        if (nowMs - lastReactTickMs >= 280) {
          lastReactTickMs = nowMs;
          onTickRef.current(simSecRef.current, activeTrains);
          updateFloatingLabel();
        }
      } else {
        const { vehicles, effectiveSource } = computeCurrentStcp(
          simSecRef.current,
          nowWallMs
        );
        activeStcpRef.current = vehicles;

        if (loadedRef.current && nowMs - lastPointUpdateMs >= 33) {
          lastPointUpdateMs = nowMs;
          const srcBus = map.getSource("stcp-vehicles") as
            | GeoJSONSource
            | undefined;
          if (srcBus) srcBus.setData(buildStcpVehiclesGeoJson(vehicles));
        }

        if (nowMs - lastReactTickMs >= 300) {
          lastReactTickMs = nowMs;
          onStcpTickRef.current(simSecRef.current, vehicles, effectiveSource);
          updateFloatingLabel();
        }
      }

      // Smooth 3D Follow Mode camera tracking
      const followId = followingVehicleIdRef.current;
      if (
        loadedRef.current &&
        followId &&
        nowMs >= followReadyAtRef.current &&
        nowMs - lastFollowEaseMsRef.current >= 240
      ) {
        const target =
          modeRef.current === "metro"
            ? activeTrainsRef.current.find((t) => t.tripId === followId)
            : activeStcpRef.current.find((b) => b.id === followId);
        if (target) {
          lastFollowEaseMsRef.current = nowMs;
          const isMobile = window.innerWidth < 768;
          map.easeTo({
            center: [target.lng, target.lat],
            padding: isMobile
              ? { bottom: 260, top: 80, left: 20, right: 20 }
              : { bottom: 0, top: 0, left: 0, right: 0 },
            duration: 250,
            easing: (t) => t,
          });
        }
      }

      rafId = requestAnimationFrame(animate);
    };

    const ensureLayers = () => {
      clearFallbackTimer();

      // Declutter Positron basemap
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
          map.setPaintProperty(layer.id, "fill-color", "#bdd2de");
        } else if (layer.id === "waterway" && layer.type === "line") {
          map.setPaintProperty(layer.id, "line-color", "#bdd2de");
        } else if (layer.id === "building" && layer.type === "fill") {
          map.setPaintProperty(layer.id, "fill-color", "#e9eef4");
          map.setPaintProperty(layer.id, "fill-opacity", 0.55);
          map.setPaintProperty(layer.id, "fill-outline-color", "#e2e8f0");
        }
      }

      // Register Metro badges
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

      // Register STCP group-colored pill badges for all 72 lines
      for (const line of stcpLines) {
        const badgeId = `stcp-badge-${line.id}`;
        if (!map.hasImage(badgeId)) {
          map.addImage(
            badgeId,
            createStcpBadgeImage(line.id, line.color, line.textColor),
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
            "fill-extrusion-color": "#e2e8f0",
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
              0.55,
              16,
              0.62,
            ],
          },
        });
      }

      const metroFilter: maplibregl.FilterSpecification = [
        "in",
        ["get", "lineId"],
        ["literal", [...visibleLinesRef.current]],
      ];
      const stcpFilter: maplibregl.FilterSpecification = [
        "in",
        ["get", "lineId"],
        ["literal", [...visibleStcpLinesRef.current]],
      ];

      const metroVis = modeRef.current === "metro" ? "visible" : "none";
      const stcpVis = modeRef.current === "stcp" ? "visible" : "none";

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
          layout: {
            visibility: metroVis,
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": "#334155",
            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              6.2,
              13,
              9.8,
              16,
              14,
            ],
            "line-opacity": 0.9,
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
          layout: {
            visibility: metroVis,
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": ["get", "color"],
            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              3.4,
              13,
              5.8,
              16,
              8.2,
            ],
            "line-opacity": 1,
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

      if (!map.getLayer("metro-stations-hit")) {
        map.addLayer({
          id: "metro-stations-hit",
          type: "circle",
          source: "metro-stations",
          layout: { visibility: metroVis },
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
          layout: { visibility: metroVis },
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
            "circle-color": "#ffffff",
            "circle-stroke-color": "#1e293b",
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

      // ---------- STCP LAYERS ----------
      if (!map.getSource("stcp-lines")) {
        map.addSource("stcp-lines", {
          type: "geojson",
          data: buildStcpLinesGeoJson(),
        });
      }

      if (!map.getLayer("stcp-lines-base")) {
        map.addLayer({
          id: "stcp-lines-base",
          type: "line",
          source: "stcp-lines",
          filter: stcpFilter,
          layout: {
            visibility: stcpVis,
            "line-join": "round",
            "line-cap": "round",
          },
          paint: {
            "line-color": "#334155",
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
            "line-opacity": 0.42,
          },
        });
      }

      if (!map.getLayer("stcp-lines-core")) {
        map.addLayer({
          id: "stcp-lines-core",
          type: "line",
          source: "stcp-lines",
          filter: stcpFilter,
          layout: {
            visibility: stcpVis,
            "line-join": "round",
            "line-cap": "round",
          },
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
            "line-opacity": 0.88,
          },
        });
      }

      if (!map.getSource("stcp-stops")) {
        map.addSource("stcp-stops", {
          type: "geojson",
          data: buildStcpStopsGeoJson(visibleStcpLinesRef.current),
        });
      }

      if (!map.getLayer("stcp-stops-hit")) {
        map.addLayer({
          id: "stcp-stops-hit",
          type: "circle",
          source: "stcp-stops",
          layout: { visibility: stcpVis },
          paint: {
            "circle-radius": 18,
            "circle-color": "#000000",
            "circle-opacity": 0.01,
          },
        });
      }

      if (!map.getLayer("stcp-stops-selected")) {
        map.addLayer({
          id: "stcp-stops-selected",
          type: "circle",
          source: "stcp-stops",
          filter: ["==", ["get", "id"], ""],
          layout: { visibility: stcpVis },
          paint: {
            "circle-radius": 13,
            "circle-color": "#0072CE",
            "circle-opacity": 0.25,
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#0072CE",
          },
        });
      }

      if (!map.getLayer("stcp-stops-outer")) {
        map.addLayer({
          id: "stcp-stops-outer",
          type: "circle",
          source: "stcp-stops",
          layout: { visibility: stcpVis },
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
            "circle-color": "#ffffff",
            "circle-stroke-color": "#334155",
            "circle-stroke-width": 2,
          },
        });
      }

      if (map.getStyle()?.glyphs && !map.getLayer("stcp-stops-labels")) {
        map.addLayer({
          id: "stcp-stops-labels",
          type: "symbol",
          source: "stcp-stops",
          minzoom: 12.6,
          layout: {
            visibility: stcpVis,
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Bold"],
            "text-size": [
              "interpolate",
              ["linear"],
              ["zoom"],
              12,
              10,
              15,
              12.5,
            ],
            "text-anchor": "left",
            "text-offset": [0.85, 0],
            "text-optional": true,
          },
          paint: {
            "text-color": "#0f172a",
            "text-halo-color": "rgba(255, 255, 255, 0.94)",
            "text-halo-width": 1.6,
          },
        });
      }

      // ---------- VEHICLE POINTS & BADGES ----------
      const initialTrains = computeActiveTrains(
        simSecRef.current,
        visibleLinesRef.current
      );
      activeTrainsRef.current = initialTrains;

      const initStcp = computeCurrentStcp(simSecRef.current, Date.now());
      activeStcpRef.current = initStcp.vehicles;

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
          filter: ["==", ["get", "tripId"], selectedTrainRef.current ?? ""],
          layout: { visibility: metroVis },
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
            visibility: metroVis,
            "icon-image": ["get", "badgeIcon"],
            "icon-size": [
              "interpolate",
              ["linear"],
              ["zoom"],
              10,
              0.78,
              13,
              0.94,
              16,
              1.12,
            ],
            "icon-offset": [0, -28],
            "icon-rotation-alignment": "viewport",
            "icon-pitch-alignment": "viewport",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });
      }

      if (!map.getSource("stcp-vehicles")) {
        map.addSource("stcp-vehicles", {
          type: "geojson",
          data: buildStcpVehiclesGeoJson(initStcp.vehicles),
        });
      }

      if (!map.getLayer("stcp-vehicles-hit")) {
        map.addLayer({
          id: "stcp-vehicles-hit",
          type: "circle",
          source: "stcp-vehicles",
          layout: { visibility: stcpVis },
          paint: {
            "circle-radius": 28,
            "circle-color": "#000000",
            "circle-opacity": 0.01,
          },
        });
      }

      if (!map.getLayer("stcp-vehicles-selected")) {
        map.addLayer({
          id: "stcp-vehicles-selected",
          type: "circle",
          source: "stcp-vehicles",
          filter: ["==", ["get", "vehicleId"], ""],
          layout: { visibility: stcpVis },
          paint: {
            "circle-radius": 20,
            "circle-color": ["get", "color"],
            "circle-opacity": 0.25,
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#0f172a",
          },
        });
      }

      if (!map.getLayer("stcp-vehicles-badge")) {
        map.addLayer({
          id: "stcp-vehicles-badge",
          type: "symbol",
          source: "stcp-vehicles",
          layout: {
            visibility: stcpVis,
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

      // Shared Three.js layer (pooled THREE.Group for both Metro & STCP) below badges
      if (!map.getLayer("transit-3d-models")) {
        map.addLayer(createThreeTransitLayer(), "metro-trains-badge");
      }

      loadedRef.current = true;
      onTickRef.current(simSecRef.current, initialTrains);
      onStcpTickRef.current(
        simSecRef.current,
        initStcp.vehicles,
        initStcp.effectiveSource
      );
      updateFloatingLabel();

      if (!rafStarted) {
        rafStarted = true;
        rafId = requestAnimationFrame(animate);
      }
    };

    const handleStyleLoad = () => ensureLayers();
    const handleMapError = (e: { error?: unknown }) => {
      console.error("[MetroMap] MapLibre error:", e?.error ?? e);
    };

    fallbackTimer = setTimeout(() => {
      if (!loadedRef.current) applyFallbackStyle();
    }, 8000);

    const handleClick = (e: MapLayerMouseEvent) => {
      if (!loadedRef.current) return;
      if (modeRef.current === "metro") {
        const features = map.queryRenderedFeatures(e.point, {
          layers: ["metro-trains-hit", "metro-stations-hit"],
        });
        const tr = features.find((f) => f.layer.id === "metro-trains-hit");
        if (tr?.properties?.tripId) {
          onSelectTrainRef.current(String(tr.properties.tripId));
          return;
        }
        const st = features.find((f) => f.layer.id === "metro-stations-hit");
        if (st?.properties?.id) {
          onSelectStationRef.current(String(st.properties.id));
          return;
        }
      } else {
        const features = map.queryRenderedFeatures(e.point, {
          layers: ["stcp-vehicles-hit", "stcp-stops-hit"],
        });
        const v = features.find((f) => f.layer.id === "stcp-vehicles-hit");
        if (v?.properties?.vehicleId) {
          onSelectStcpVehicleRef.current(String(v.properties.vehicleId));
          return;
        }
        const st = features.find((f) => f.layer.id === "stcp-stops-hit");
        if (st?.properties?.id) {
          onSelectStcpStopRef.current(String(st.properties.id));
          return;
        }
      }
      onClearSelectionRef.current();
    };

    const handleMouseMove = (e: MapLayerMouseEvent) => {
      if (!loadedRef.current) return;
      const queryLayers =
        modeRef.current === "metro"
          ? ["metro-trains-hit", "metro-stations-hit"]
          : ["stcp-vehicles-hit", "stcp-stops-hit"];
      const features = map.queryRenderedFeatures(e.point, {
        layers: queryLayers,
      });

      if (features.length > 0) {
        map.getCanvas().style.cursor = "pointer";
        if (modeRef.current === "metro") {
          const tr = features.find((f) => f.layer.id === "metro-trains-hit");
          if (tr?.properties?.tripId) {
            hoveredVehicleRef.current = String(tr.properties.tripId);
            setHoveredStopName(null);
            updateFloatingLabel();
            return;
          }
          hoveredVehicleRef.current = null;
          updateFloatingLabel();
          const st = features.find((f) => f.layer.id === "metro-stations-hit");
          if (st?.properties?.id) {
            const found = stationMap.get(String(st.properties.id));
            if (found) {
              setHoveredStopName({ name: found.name, x: e.point.x, y: e.point.y });
              return;
            }
          }
        } else {
          const v = features.find((f) => f.layer.id === "stcp-vehicles-hit");
          if (v?.properties?.vehicleId) {
            hoveredVehicleRef.current = String(v.properties.vehicleId);
            setHoveredStopName(null);
            updateFloatingLabel();
            return;
          }
          hoveredVehicleRef.current = null;
          updateFloatingLabel();
          const st = features.find((f) => f.layer.id === "stcp-stops-hit");
          if (st?.properties?.id) {
            const found = stcpStopMap.get(String(st.properties.id));
            if (found) {
              setHoveredStopName({ name: found.name, x: e.point.x, y: e.point.y });
              return;
            }
          }
        }
      } else {
        map.getCanvas().style.cursor = "";
        hoveredVehicleRef.current = null;
        updateFloatingLabel();
        setHoveredStopName(null);
      }
    };

    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = "";
      hoveredVehicleRef.current = null;
      setHoveredStopName(null);
      updateFloatingLabel();
    };

    const handleCameraMove = () => updateFloatingLabel();

    const handleUserInteract = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent && followingVehicleIdRef.current) {
        onStopFollowingRef.current();
      }
    };

    const canvas = map.getCanvas();
    map.on("style.load", handleStyleLoad);
    map.on("load", handleStyleLoad);
    map.on("error", handleMapError);
    map.on("click", handleClick);
    map.on("mousemove", handleMouseMove);
    map.on("move", handleCameraMove);
    map.on("dragstart", handleUserInteract);
    map.on("rotatestart", handleUserInteract);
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
      map.off("dragstart", handleUserInteract);
      map.off("rotatestart", handleUserInteract);
      canvas.removeEventListener("mouseleave", handleMouseLeave);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch layer visibility cleanly on mode toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const metroVis = mode === "metro" ? "visible" : "none";
    const stcpVis = mode === "stcp" ? "visible" : "none";
    for (const id of METRO_LAYER_IDS) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", metroVis);
    }
    for (const id of STCP_LAYER_IDS) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", stcpVis);
    }
    hoveredVehicleRef.current = null;
    setHoveredStopName(null);
    setFloatingLabel(null);
    map.triggerRepaint();
  }, [mode]);

  // Toggle 2D / 3D perspective smoothly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (initial3DMountRef.current) {
      initial3DMountRef.current = false;
      return;
    }
    map.easeTo({
      pitch: is3D ? 56 : 0,
      bearing: is3D ? -15 : 0,
      duration: 650,
      essential: true,
    });
  }, [is3D]);

  // Sync Metro line filters
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const filter: maplibregl.FilterSpecification = [
      "in",
      ["get", "lineId"],
      ["literal", [...visibleLines]],
    ];
    for (const id of ["metro-lines-base", "metro-lines-core"]) {
      if (map.getLayer(id)) map.setFilter(id, filter);
    }
    const stationSrc = map.getSource("metro-stations") as GeoJSONSource | undefined;
    if (stationSrc) stationSrc.setData(buildStationsGeoJson(visibleLines));
    const active = computeActiveTrains(simSecRef.current, visibleLines);
    activeTrainsRef.current = active;
    const trainSrc = map.getSource("metro-trains") as GeoJSONSource | undefined;
    if (trainSrc) trainSrc.setData(buildTrainsPointsGeoJson(active));
    onTickRef.current(simSecRef.current, active);
    map.triggerRepaint();
  }, [visibleLines]);

  // Sync STCP line filters & live vehicles
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const filter: maplibregl.FilterSpecification = [
      "in",
      ["get", "lineId"],
      ["literal", [...visibleStcpLines]],
    ];
    for (const id of ["stcp-lines-base", "stcp-lines-core"]) {
      if (map.getLayer(id)) map.setFilter(id, filter);
    }
    const stopsSrc = map.getSource("stcp-stops") as GeoJSONSource | undefined;
    if (stopsSrc) stopsSrc.setData(buildStcpStopsGeoJson(visibleStcpLines));

    const { vehicles, effectiveSource } =
      stcpSource === "live_gps" && liveStcpVehicles.length > 0
        ? (() => {
            const elapsedSec =
              stcpFetchedAtMs > 0
                ? Math.max(0, (Date.now() - stcpFetchedAtMs) / 1000)
                : 0;
            const mapped = mapLiveStcpVehicles(
              liveStcpVehicles,
              visibleStcpLines,
              elapsedSec
            );
            return mapped.length > 0
              ? { vehicles: mapped, effectiveSource: "live_gps" as StcpDataSource }
              : {
                  vehicles: computeSimulatedStcpVehicles(
                    simSecRef.current,
                    visibleStcpLines
                  ),
                  effectiveSource: "schedule_sim" as StcpDataSource,
                };
          })()
        : {
            vehicles: computeSimulatedStcpVehicles(
              simSecRef.current,
              visibleStcpLines
            ),
            effectiveSource: "schedule_sim" as StcpDataSource,
          };

    activeStcpRef.current = vehicles;
    const busSrc = map.getSource("stcp-vehicles") as GeoJSONSource | undefined;
    if (busSrc) busSrc.setData(buildStcpVehiclesGeoJson(vehicles));
    onStcpTickRef.current(simSecRef.current, vehicles, effectiveSource);
    map.triggerRepaint();
  }, [visibleStcpLines, liveStcpVehicles, stcpFetchedAtMs, stcpSource]);

  // Sync selection highlights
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

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    if (map.getLayer("stcp-vehicles-selected")) {
      map.setFilter("stcp-vehicles-selected", [
        "==",
        ["get", "vehicleId"],
        selectedStcpVehicleId ?? "",
      ]);
    }
  }, [selectedStcpVehicleId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    if (map.getLayer("stcp-stops-selected")) {
      map.setFilter("stcp-stops-selected", [
        "==",
        ["get", "id"],
        selectedStcpStopId ?? "",
      ]);
    }
  }, [selectedStcpStopId]);

  // Handle flyTo requests (apply bottom-sheet padding on mobile when selecting points)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToRequest) return;
    const isMobile =
      typeof window !== "undefined" && window.innerWidth < 768;
    const padding =
      isMobile && flyToRequest.offsetForSheet
        ? { bottom: 260, top: 80, left: 20, right: 20 }
        : { bottom: 0, top: 0, left: 0, right: 0 };
    followReadyAtRef.current = performance.now() + 950;
    map.flyTo({
      center: [flyToRequest.lng, flyToRequest.lat],
      zoom: flyToRequest.zoom ?? Math.max(map.getZoom(), 14.2),
      pitch: flyToRequest.pitch ?? (is3D ? 56 : 0),
      bearing: flyToRequest.bearing ?? (is3D ? -15 : 0),
      padding,
      speed: 1.35,
      curve: 1.25,
      essential: true,
    });
  }, [flyToRequest, is3D]);

  // Handle fitBounds requests for full line framing
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitBoundsRequest) return;
    const isMobile =
      typeof window !== "undefined" && window.innerWidth < 768;
    map.fitBounds(fitBoundsRequest.bounds, {
      padding: isMobile
        ? { top: 110, bottom: 260, left: 32, right: 32 }
        : { top: 70, bottom: 90, left: 390, right: 60 },
      pitch: is3D ? 50 : 0,
      bearing: is3D ? -15 : 0,
      duration: 850,
      maxZoom: 14.8,
    });
  }, [fitBoundsRequest, is3D]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {hoveredStopName && !floatingLabel && (
        <div
          className="pointer-events-none absolute z-10 hidden -translate-x-1/2 -translate-y-full rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-medium text-slate-800 shadow-md backdrop-blur-md md:block"
          style={{ left: hoveredStopName.x, top: hoveredStopName.y - 14 }}
        >
          {hoveredStopName.name}
        </div>
      )}

      {floatingLabel && (
        <div
          className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-full items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-medium text-slate-800 shadow-md backdrop-blur-md"
          style={{ left: floatingLabel.x, top: floatingLabel.y - 36 }}
        >
          <span
            className={`flex shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold ${
              floatingLabel.isPill ? "h-4.5 px-1.5" : "h-4.5 w-4.5"
            }`}
            style={{
              backgroundColor: floatingLabel.badgeBg,
              color: floatingLabel.badgeColor,
            }}
          >
            {floatingLabel.badgeText}
          </span>
          <span className="max-w-[140px] truncate font-semibold text-slate-900">
            {floatingLabel.stationName}
          </span>
          <span className="text-slate-400">·</span>
          <span className="whitespace-nowrap tabular-nums text-slate-600">
            {floatingLabel.subtitle}
          </span>
        </div>
      )}
    </div>
  );
}
