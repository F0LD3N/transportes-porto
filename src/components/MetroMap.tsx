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
  AMP_MAX_BOUNDS,
  computeActiveTrains,
  formatDistance,
  getLocalDaySeconds,
  lineMap,
  PORTO_CENTER,
  stationMap,
} from "@/lib/metro-engine";
import type { BusNetwork, PreviousVehicleSnapshot } from "@/lib/bus-engine";
import {
  computeActiveCpTrains,
  cpLineMap,
  cpStationMap,
} from "@/lib/cp-engine";
import {
  buildBusLinesGeoJson,
  buildBusStopsGeoJson,
  buildBusVehiclesGeoJson,
  buildCpStationsGeoJson,
  buildCpTrainsPointsGeoJson,
  buildStationsGeoJson,
  buildTrainsPointsGeoJson,
  buildUserLocationGeoJson,
} from "@/lib/map-geojson";
import type { ActiveCpTrain, CpLineId } from "@/types/cp";
import {
  ensureTransitLayers,
  handleMissingBadgeImage,
  syncLayerVisibility,
} from "@/lib/map-layers";
import { buildPlannedJourneyGeoJson, type PlannedJourney } from "@/lib/route-planner";
import { getStcpFleetInfo } from "@/lib/stcp-fleet";
import type { NetworkVisibility } from "@/lib/transit-3d-layer";
import type {
  ActiveTrain,
  FitBoundsRequest,
  FlyToRequest,
  LineId,
  UserLocation,
} from "@/types/metro";
import type {
  BusDataSource,
  BusVehicle,
  RawLiveBusVehicle,
  TransitMode,
} from "@/types/bus";
import type { StcpGroupId } from "@/types/stcp";
import type { UnirGroupId } from "@/types/unir";

interface MetroMapProps {
  mode: TransitMode;
  networkVisibility: NetworkVisibility;
  theme: "light" | "dark";
  visibleLines: Set<LineId>;
  extraMetroStationIds?: Set<string>;
  visibleCpLines: Set<CpLineId>;
  extraCpStationIds?: Set<string>;
  visibleStcpLines: Set<string>;
  extraStcpStopIds?: Set<string>;
  visibleUnirLines: Set<string>;
  extraUnirStopIds?: Set<string>;
  stcpNetwork: BusNetwork<StcpGroupId> | null;
  unirNetwork: BusNetwork<UnirGroupId> | null;
  liveStcpVehicles: RawLiveBusVehicle[];
  stcpFetchedAtMs: number;
  stcpSource: BusDataSource;
  liveUnirVehicles: RawLiveBusVehicle[];
  unirFetchedAtMs: number;
  unirSource: BusDataSource;
  selectedStationId: string | null;
  selectedTrainId: string | null;
  selectedCpStationId: string | null;
  selectedCpTrainId: string | null;
  selectedStcpVehicleId: string | null;
  selectedStcpStopId: string | null;
  selectedUnirVehicleId: string | null;
  selectedUnirStopId: string | null;
  followingVehicleId: string | null;
  userLocation: UserLocation | null;
  plannedJourney?: PlannedJourney | null;
  is3D: boolean;
  flyToRequest: FlyToRequest | null;
  fitBoundsRequest: FitBoundsRequest | null;
  onMapReady?: () => void;
  onSelectStation: (stationId: string) => void;
  onSelectTrain: (trainId: string) => void;
  onSelectCpStation: (stationId: string) => void;
  onSelectCpTrain: (trainId: string) => void;
  onSelectStcpVehicle: (vehicleId: string) => void;
  onSelectStcpStop: (stopId: string) => void;
  onSelectUnirVehicle: (vehicleId: string) => void;
  onSelectUnirStop: (stopId: string) => void;
  onStopFollowing: () => void;
  onClearSelection: () => void;
  onTick: (simSec: number, trains: ActiveTrain[]) => void;
  onCpTick: (simSec: number, trains: ActiveCpTrain[]) => void;
  onStcpTick: (
    simSec: number,
    vehicles: BusVehicle[],
    effectiveSource: BusDataSource
  ) => void;
  onUnirTick: (
    simSec: number,
    vehicles: BusVehicle[],
    effectiveSource: BusDataSource
  ) => void;
}

const OPENFREEMAP_LIGHT_STYLE = "https://tiles.openfreemap.org/styles/positron";
const OPENFREEMAP_DARK_STYLE = "https://tiles.openfreemap.org/styles/dark";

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

const FALLBACK_DARK_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [
    {
      id: "dark-bg",
      type: "background",
      paint: { "background-color": "#0f172a" },
    },
  ],
};

interface FloatingLabelContent {
  id: string;
  badgeText: string;
  badgeBg: string;
  badgeColor: string;
  stationName: string;
  subtitle: string;
  fleetCaption?: string;
  isPill: boolean;
}

export default function MetroMap({
  mode,
  networkVisibility,
  theme,
  visibleLines,
  extraMetroStationIds,
  visibleCpLines,
  extraCpStationIds,
  visibleStcpLines,
  extraStcpStopIds,
  visibleUnirLines,
  extraUnirStopIds,
  stcpNetwork,
  unirNetwork,
  liveStcpVehicles,
  stcpFetchedAtMs,
  stcpSource,
  liveUnirVehicles,
  unirFetchedAtMs,
  unirSource,
  selectedStationId,
  selectedTrainId,
  selectedCpStationId,
  selectedCpTrainId,
  selectedStcpVehicleId,
  selectedStcpStopId,
  selectedUnirVehicleId,
  selectedUnirStopId,
  followingVehicleId,
  userLocation,
  plannedJourney = null,
  is3D,
  flyToRequest,
  fitBoundsRequest,
  onMapReady,
  onSelectStation,
  onSelectTrain,
  onSelectCpStation,
  onSelectCpTrain,
  onSelectStcpVehicle,
  onSelectStcpStop,
  onSelectUnirVehicle,
  onSelectUnirStop,
  onStopFollowing,
  onClearSelection,
  onTick,
  onCpTick,
  onStcpTick,
  onUnirTick,
}: MetroMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const floatingLabelElRef = useRef<HTMLDivElement | null>(null);
  const loadedRef = useRef(false);
  const initial3DMountRef = useRef(true);
  const initialThemeMountRef = useRef(true);
  const lastFloatingKeyRef = useRef<string>("");

  const modeRef = useRef(mode);
  const networkVisibilityRef = useRef(networkVisibility);
  const themeRef = useRef(theme);
  const is3DRef = useRef(is3D);
  const visibleLinesRef = useRef(visibleLines);
  const extraMetroStationIdsRef = useRef(extraMetroStationIds);
  const visibleCpLinesRef = useRef(visibleCpLines);
  const extraCpStationIdsRef = useRef(extraCpStationIds);
  const visibleStcpLinesRef = useRef(visibleStcpLines);
  const extraStcpStopIdsRef = useRef(extraStcpStopIds);
  const visibleUnirLinesRef = useRef(visibleUnirLines);
  const extraUnirStopIdsRef = useRef(extraUnirStopIds);
  const stcpNetworkRef = useRef(stcpNetwork);
  const unirNetworkRef = useRef(unirNetwork);
  const liveStcpVehiclesRef = useRef(liveStcpVehicles);
  const stcpFetchedAtMsRef = useRef(stcpFetchedAtMs);
  const stcpSourceRef = useRef(stcpSource);
  const liveUnirVehiclesRef = useRef(liveUnirVehicles);
  const unirFetchedAtMsRef = useRef(unirFetchedAtMs);
  const unirSourceRef = useRef(unirSource);
  const selectedStationRef = useRef(selectedStationId);
  const selectedTrainRef = useRef(selectedTrainId);
  const selectedCpStationRef = useRef(selectedCpStationId);
  const selectedCpTrainRef = useRef(selectedCpTrainId);
  const selectedStcpVehicleRef = useRef(selectedStcpVehicleId);
  const selectedStcpStopRef = useRef(selectedStcpStopId);
  const selectedUnirVehicleRef = useRef(selectedUnirVehicleId);
  const selectedUnirStopRef = useRef(selectedUnirStopId);
  const followingVehicleIdRef = useRef(followingVehicleId);
  const userLocationRef = useRef(userLocation);
  const plannedJourneyRef = useRef(plannedJourney);
  const followReadyAtRef = useRef<number>(0);
  const lastFollowEaseMsRef = useRef<number>(0);
  const hoveredVehicleRef = useRef<string | null>(null);
  const simSecRef = useRef<number>(0);
  const activeTrainsRef = useRef<ActiveTrain[]>([]);
  const activeCpTrainsRef = useRef<ActiveCpTrain[]>([]);
  const activeStcpRef = useRef<BusVehicle[]>([]);
  const activeUnirRef = useRef<BusVehicle[]>([]);
  const prevStcpPositionsRef = useRef<Map<string, PreviousVehicleSnapshot>>(
    new Map()
  );
  const lastRenderedStcpRef = useRef<BusVehicle[]>([]);
  const prevPollMsRef = useRef<number>(0);
  const prevUnirPositionsRef = useRef<Map<string, PreviousVehicleSnapshot>>(
    new Map()
  );
  const lastRenderedUnirRef = useRef<BusVehicle[]>([]);
  const prevUnirPollMsRef = useRef<number>(0);

  const onMapReadyRef = useRef(onMapReady);
  const onTickRef = useRef(onTick);
  const onCpTickRef = useRef(onCpTick);
  const onStcpTickRef = useRef(onStcpTick);
  const onUnirTickRef = useRef(onUnirTick);
  const onSelectStationRef = useRef(onSelectStation);
  const onSelectTrainRef = useRef(onSelectTrain);
  const onSelectCpStationRef = useRef(onSelectCpStation);
  const onSelectCpTrainRef = useRef(onSelectCpTrain);
  const onSelectStcpVehicleRef = useRef(onSelectStcpVehicle);
  const onSelectStcpStopRef = useRef(onSelectStcpStop);
  const onSelectUnirVehicleRef = useRef(onSelectUnirVehicle);
  const onSelectUnirStopRef = useRef(onSelectUnirStop);
  const onStopFollowingRef = useRef(onStopFollowing);
  const onClearSelectionRef = useRef(onClearSelection);

  const [hoveredStopName, setHoveredStopName] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const [floatingLabel, setFloatingLabel] =
    useState<FloatingLabelContent | null>(null);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    networkVisibilityRef.current = networkVisibility;
  }, [networkVisibility]);
  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);
  useEffect(() => {
    is3DRef.current = is3D;
  }, [is3D]);
  useEffect(() => {
    visibleLinesRef.current = visibleLines;
  }, [visibleLines]);
  useEffect(() => {
    extraMetroStationIdsRef.current = extraMetroStationIds;
  }, [extraMetroStationIds]);
  useEffect(() => {
    visibleCpLinesRef.current = visibleCpLines;
  }, [visibleCpLines]);
  useEffect(() => {
    extraCpStationIdsRef.current = extraCpStationIds;
  }, [extraCpStationIds]);
  useEffect(() => {
    visibleStcpLinesRef.current = visibleStcpLines;
  }, [visibleStcpLines]);
  useEffect(() => {
    extraStcpStopIdsRef.current = extraStcpStopIds;
  }, [extraStcpStopIds]);
  useEffect(() => {
    visibleUnirLinesRef.current = visibleUnirLines;
  }, [visibleUnirLines]);
  useEffect(() => {
    extraUnirStopIdsRef.current = extraUnirStopIds;
  }, [extraUnirStopIds]);
  useEffect(() => {
    stcpNetworkRef.current = stcpNetwork;
  }, [stcpNetwork]);
  useEffect(() => {
    unirNetworkRef.current = unirNetwork;
  }, [unirNetwork]);
  useEffect(() => {
    if (stcpFetchedAtMs > 0 && stcpFetchedAtMs !== prevPollMsRef.current) {
      prevPollMsRef.current = stcpFetchedAtMs;
      const snap = new Map<string, PreviousVehicleSnapshot>();
      for (const v of lastRenderedStcpRef.current) {
        snap.set(v.id, {
          lat: v.lat,
          lng: v.lng,
          routeDistM: v.routeDistM,
          direction: v.direction,
          lineId: v.lineId,
        });
      }
      prevStcpPositionsRef.current = snap;
    }
    liveStcpVehiclesRef.current = liveStcpVehicles;
    stcpFetchedAtMsRef.current = stcpFetchedAtMs;
  }, [liveStcpVehicles, stcpFetchedAtMs]);
  useEffect(() => {
    stcpSourceRef.current = stcpSource;
  }, [stcpSource]);
  useEffect(() => {
    if (unirFetchedAtMs > 0 && unirFetchedAtMs !== prevUnirPollMsRef.current) {
      prevUnirPollMsRef.current = unirFetchedAtMs;
      const snap = new Map<string, PreviousVehicleSnapshot>();
      for (const v of lastRenderedUnirRef.current) {
        snap.set(v.id, {
          lat: v.lat,
          lng: v.lng,
          routeDistM: v.routeDistM,
          direction: v.direction,
          lineId: v.lineId,
        });
      }
      prevUnirPositionsRef.current = snap;
    }
    liveUnirVehiclesRef.current = liveUnirVehicles;
    unirFetchedAtMsRef.current = unirFetchedAtMs;
  }, [liveUnirVehicles, unirFetchedAtMs]);
  useEffect(() => {
    unirSourceRef.current = unirSource;
  }, [unirSource]);
  useEffect(() => {
    selectedStationRef.current = selectedStationId;
  }, [selectedStationId]);
  useEffect(() => {
    selectedTrainRef.current = selectedTrainId;
  }, [selectedTrainId]);
  useEffect(() => {
    selectedCpStationRef.current = selectedCpStationId;
  }, [selectedCpStationId]);
  useEffect(() => {
    selectedCpTrainRef.current = selectedCpTrainId;
  }, [selectedCpTrainId]);
  useEffect(() => {
    selectedStcpVehicleRef.current = selectedStcpVehicleId;
  }, [selectedStcpVehicleId]);
  useEffect(() => {
    selectedStcpStopRef.current = selectedStcpStopId;
  }, [selectedStcpStopId]);
  useEffect(() => {
    selectedUnirVehicleRef.current = selectedUnirVehicleId;
  }, [selectedUnirVehicleId]);
  useEffect(() => {
    selectedUnirStopRef.current = selectedUnirStopId;
  }, [selectedUnirStopId]);
  useEffect(() => {
    if (
      followingVehicleId &&
      followingVehicleId !== followingVehicleIdRef.current
    ) {
      followReadyAtRef.current = performance.now() + 950;
    }
    followingVehicleIdRef.current = followingVehicleId;
  }, [followingVehicleId]);
  useEffect(() => {
    userLocationRef.current = userLocation;
  }, [userLocation]);
  useEffect(() => {
    onMapReadyRef.current = onMapReady;
  }, [onMapReady]);
  useEffect(() => {
    onTickRef.current = onTick;
  }, [onTick]);
  useEffect(() => {
    onCpTickRef.current = onCpTick;
  }, [onCpTick]);
  useEffect(() => {
    onStcpTickRef.current = onStcpTick;
  }, [onStcpTick]);
  useEffect(() => {
    onUnirTickRef.current = onUnirTick;
  }, [onUnirTick]);
  useEffect(() => {
    onSelectStationRef.current = onSelectStation;
  }, [onSelectStation]);
  useEffect(() => {
    onSelectTrainRef.current = onSelectTrain;
  }, [onSelectTrain]);
  useEffect(() => {
    onSelectCpStationRef.current = onSelectCpStation;
  }, [onSelectCpStation]);
  useEffect(() => {
    onSelectCpTrainRef.current = onSelectCpTrain;
  }, [onSelectCpTrain]);
  useEffect(() => {
    onSelectStcpVehicleRef.current = onSelectStcpVehicle;
  }, [onSelectStcpVehicle]);
  useEffect(() => {
    onSelectStcpStopRef.current = onSelectStcpStop;
  }, [onSelectStcpStop]);
  useEffect(() => {
    onSelectUnirVehicleRef.current = onSelectUnirVehicle;
  }, [onSelectUnirVehicle]);
  useEffect(() => {
    onSelectUnirStopRef.current = onSelectUnirStop;
  }, [onSelectUnirStop]);
  useEffect(() => {
    onStopFollowingRef.current = onStopFollowing;
  }, [onStopFollowing]);
  useEffect(() => {
    onClearSelectionRef.current = onClearSelection;
  }, [onClearSelection]);

  const computeCurrentStcp = (
    sec: number,
    nowWallMs: number
  ): { vehicles: BusVehicle[]; effectiveSource: BusDataSource } => {
    const net = stcpNetworkRef.current;
    if (!net || visibleStcpLinesRef.current.size === 0) {
      return { vehicles: [], effectiveSource: "schedule_sim" };
    }
    if (
      stcpSourceRef.current === "live_gps" &&
      liveStcpVehiclesRef.current.length > 0
    ) {
      const elapsedSec =
        stcpFetchedAtMsRef.current > 0
          ? Math.max(0, (nowWallMs - stcpFetchedAtMsRef.current) / 1000)
          : 0;
      const mapped = net.mapLiveVehicles(
        liveStcpVehiclesRef.current,
        visibleStcpLinesRef.current,
        elapsedSec,
        prevStcpPositionsRef.current,
        sec
      );
      if (mapped.length > 0) {
        lastRenderedStcpRef.current = mapped;
        return { vehicles: mapped, effectiveSource: "live_gps" };
      }
    }
    const sim = net.computeSimulatedVehicles(sec, visibleStcpLinesRef.current);
    lastRenderedStcpRef.current = sim;
    return { vehicles: sim, effectiveSource: "schedule_sim" };
  };

  const computeCurrentUnir = (
    sec: number,
    nowWallMs: number
  ): { vehicles: BusVehicle[]; effectiveSource: BusDataSource } => {
    const net = unirNetworkRef.current;
    if (!net || visibleUnirLinesRef.current.size === 0) {
      return { vehicles: [], effectiveSource: "schedule_sim" };
    }
    if (
      unirSourceRef.current === "live_gps" &&
      liveUnirVehiclesRef.current.length > 0
    ) {
      const elapsedSec =
        unirFetchedAtMsRef.current > 0
          ? Math.max(0, (nowWallMs - unirFetchedAtMsRef.current) / 1000)
          : 0;
      const mapped = net.mapLiveVehicles(
        liveUnirVehiclesRef.current,
        visibleUnirLinesRef.current,
        elapsedSec,
        prevUnirPositionsRef.current,
        sec
      );
      if (mapped.length > 0) {
        lastRenderedUnirRef.current = mapped;
        return { vehicles: mapped, effectiveSource: "live_gps" };
      }
    }
    const sim = net.computeSimulatedVehicles(sec, visibleUnirLinesRef.current);
    lastRenderedUnirRef.current = sim;
    return { vehicles: sim, effectiveSource: "schedule_sim" };
  };

  // Initialize MapLibre + Three.js CustomLayer
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    simSecRef.current = getLocalDaySeconds();
    maplibregl.setWorkerUrl("/maplibre-gl-worker.js");

    const map = new maplibregl.Map({
      container: containerRef.current,
      style:
        themeRef.current === "dark"
          ? OPENFREEMAP_DARK_STYLE
          : OPENFREEMAP_LIGHT_STYLE,
      center: [PORTO_CENTER.lng, PORTO_CENTER.lat],
      zoom: PORTO_CENTER.zoom,
      pitch: is3DRef.current ? 56 : 0,
      bearing: is3DRef.current ? -15 : 0,
      minZoom: 9.2,
      maxZoom: 17.8,
      maxBounds: AMP_MAX_BOUNDS,
      pitchWithRotate: true,
      dragRotate: true,
      touchPitch: true,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      "bottom-right"
    );

    if (typeof window !== "undefined" && window.innerWidth < 640) {
      const collapseMobileAttrib = () => {
        const attribEl = containerRef.current?.querySelector(
          ".maplibregl-ctrl-attrib"
        );
        if (attribEl) {
          attribEl.removeAttribute("open");
          attribEl.classList.remove("maplibregl-compact-show");
        }
      };
      map.once("load", collapseMobileAttrib);
      map.once("idle", collapseMobileAttrib);
    }

    mapRef.current = map;

    let rafId = 0;
    let rafStarted = false;
    let isPageHidden =
      typeof document !== "undefined" ? document.hidden : false;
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
        map.setStyle(
          themeRef.current === "dark"
            ? FALLBACK_DARK_STYLE
            : FALLBACK_LIGHT_STYLE
        );
      } catch {
        // Ignore if map was removed
      }
    };

    const positionFloatingDom = (lng: number, lat: number) => {
      const el = floatingLabelElRef.current;
      if (!el) return;
      const pt = map.project([lng, lat]);
      el.style.transform = `translate3d(${pt.x}px, ${pt.y - 36}px, 0) translate(-50%, -100%)`;
    };

    const getFloatingTarget = (): {
      content: FloatingLabelContent;
      lng: number;
      lat: number;
    } | null => {
      const vis = networkVisibilityRef.current;

      if (vis.metro) {
        const targetId = selectedTrainRef.current ?? hoveredVehicleRef.current;
        if (targetId) {
          const tr = activeTrainsRef.current.find((t) => t.tripId === targetId);
          if (tr) {
            const line = lineMap.get(tr.lineId);
            return {
              lng: tr.lng,
              lat: tr.lat,
              content: {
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
                isPill: false,
              },
            };
          }
        }
      }

      if (vis.cp) {
        const targetId =
          selectedCpTrainRef.current ?? hoveredVehicleRef.current;
        if (targetId) {
          const tr = activeCpTrainsRef.current.find(
            (t) => t.tripId === targetId
          );
          if (tr) {
            const line = cpLineMap.get(tr.lineId);
            return {
              lng: tr.lng,
              lat: tr.lat,
              content: {
                id: tr.tripId,
                badgeText: tr.lineId,
                badgeBg: line?.color ?? "#006A4E",
                badgeColor: line?.textColor ?? "#FFFFFF",
                stationName:
                  tr.status === "stopped" ? tr.fromStationName : tr.toStationName,
                subtitle:
                  tr.status === "stopped"
                    ? "na estação"
                    : formatDistance(tr.distanceToNextM),
                isPill: true,
              },
            };
          }
        }
      }

      if (vis.stcp) {
        const targetId =
          selectedStcpVehicleRef.current ?? hoveredVehicleRef.current;
        if (targetId) {
          const v = activeStcpRef.current.find((b) => b.id === targetId);
          if (v) {
            const line = stcpNetworkRef.current?.lineMap.get(v.lineId);
            const fleet = getStcpFleetInfo(v.fleetId);
            const fleetCaption = fleet
              ? `#${fleet.fleetId} · ${fleet.model} · ${
                  fleet.fuel === "Elétrico" ? "⚡ Elétrico" : fleet.fuel
                }${fleet.articulated ? " · Articulado" : ""}`
              : v.fleetId
                ? `#${v.fleetId}`
                : undefined;
            return {
              lng: v.lng,
              lat: v.lat,
              content: {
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
                fleetCaption,
                isPill: true,
              },
            };
          }
        }
      }

      if (vis.unir) {
        const targetId =
          selectedUnirVehicleRef.current ?? hoveredVehicleRef.current;
        if (targetId) {
          const v = activeUnirRef.current.find((b) => b.id === targetId);
          if (v) {
            const line = unirNetworkRef.current?.lineMap.get(v.lineId);
            return {
              lng: v.lng,
              lat: v.lat,
              content: {
                id: v.id,
                badgeText: v.lineId,
                badgeBg: line?.color ?? "#009B77",
                badgeColor: line?.textColor ?? "#FFFFFF",
                stationName:
                  v.status === "stopped" ? v.fromStopName : v.toStopName,
                subtitle:
                  v.status === "stopped"
                    ? "na paragem"
                    : formatDistance(v.distanceToNextM),
                isPill: true,
              },
            };
          }
        }
      }

      return null;
    };

    const syncFloatingLabel = (forceContent = false) => {
      const target = getFloatingTarget();
      if (!target) {
        if (lastFloatingKeyRef.current !== "") {
          lastFloatingKeyRef.current = "";
          setFloatingLabel(null);
        }
        return;
      }
      positionFloatingDom(target.lng, target.lat);
      const key = `${target.content.id}|${target.content.stationName}|${target.content.subtitle}|${target.content.fleetCaption ?? ""}`;
      if (forceContent || key !== lastFloatingKeyRef.current) {
        lastFloatingKeyRef.current = key;
        setFloatingLabel(target.content);
        requestAnimationFrame(() => positionFloatingDom(target.lng, target.lat));
      }
    };

    const animate = (nowMs: number) => {
      if (isPageHidden) {
        rafStarted = false;
        return;
      }

      simSecRef.current = getLocalDaySeconds();
      const nowWallMs = Date.now();
      const vis = networkVisibilityRef.current;
      const shouldUpdatePts = loadedRef.current && nowMs - lastPointUpdateMs >= 33;
      const shouldReactTick = nowMs - lastReactTickMs >= 320;
      let anyMoved = false;

      if (vis.metro) {
        const trains = computeActiveTrains(
          simSecRef.current,
          visibleLinesRef.current
        );
        activeTrainsRef.current = trains;

        if (shouldUpdatePts && trains.length > 0) {
          const srcPts = map.getSource("metro-trains") as
            | GeoJSONSource
            | undefined;
          if (srcPts) srcPts.setData(buildTrainsPointsGeoJson(trains));
          anyMoved = true;
        }
        if (shouldReactTick) {
          onTickRef.current(simSecRef.current, trains);
        }
      }

      if (vis.cp) {
        const trains = computeActiveCpTrains(
          simSecRef.current,
          visibleCpLinesRef.current
        );
        activeCpTrainsRef.current = trains;

        if (shouldUpdatePts && trains.length > 0) {
          const srcPts = map.getSource("cp-trains") as
            | GeoJSONSource
            | undefined;
          if (srcPts) srcPts.setData(buildCpTrainsPointsGeoJson(trains));
          anyMoved = true;
        }
        if (shouldReactTick) {
          onCpTickRef.current(simSecRef.current, trains);
        }
      }

      if (vis.stcp) {
        const { vehicles, effectiveSource } = computeCurrentStcp(
          simSecRef.current,
          nowWallMs
        );
        activeStcpRef.current = vehicles;

        if (shouldUpdatePts && vehicles.length > 0) {
          const srcBus = map.getSource("stcp-vehicles") as
            | GeoJSONSource
            | undefined;
          if (srcBus) {
            srcBus.setData(
              buildBusVehiclesGeoJson("stcp", stcpNetworkRef.current, vehicles)
            );
          }
          anyMoved = true;
        }
        if (shouldReactTick) {
          onStcpTickRef.current(simSecRef.current, vehicles, effectiveSource);
        }
      }

      if (vis.unir) {
        const { vehicles, effectiveSource } = computeCurrentUnir(
          simSecRef.current,
          nowWallMs
        );
        activeUnirRef.current = vehicles;

        if (shouldUpdatePts && vehicles.length > 0) {
          const srcBus = map.getSource("unir-vehicles") as
            | GeoJSONSource
            | undefined;
          if (srcBus) {
            srcBus.setData(
              buildBusVehiclesGeoJson("unir", unirNetworkRef.current, vehicles)
            );
          }
          anyMoved = true;
        }
        if (shouldReactTick) {
          onUnirTickRef.current(simSecRef.current, vehicles, effectiveSource);
        }
      }

      if (shouldUpdatePts) {
        lastPointUpdateMs = nowMs;
        if (anyMoved) map.triggerRepaint();
        const t = getFloatingTarget();
        if (t) positionFloatingDom(t.lng, t.lat);
      }

      if (shouldReactTick) {
        lastReactTickMs = nowMs;
        syncFloatingLabel();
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
          (vis.metro
            ? activeTrainsRef.current.find((t) => t.tripId === followId)
            : undefined) ??
          (vis.cp
            ? activeCpTrainsRef.current.find((t) => t.tripId === followId)
            : undefined) ??
          (vis.stcp
            ? activeStcpRef.current.find((b) => b.id === followId)
            : undefined) ??
          (vis.unir
            ? activeUnirRef.current.find((b) => b.id === followId)
            : undefined);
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

    const startLoopIfVisible = () => {
      if (!isPageHidden && loadedRef.current && !rafStarted) {
        rafStarted = true;
        rafId = requestAnimationFrame(animate);
      }
    };

    const handleVisibilityChange = () => {
      isPageHidden = document.hidden;
      if (isPageHidden) {
        cancelAnimationFrame(rafId);
        rafStarted = false;
      } else {
        startLoopIfVisible();
      }
    };

    const handleStyleImageMissing = (e: { id: string }) => {
      handleMissingBadgeImage(
        map,
        e.id,
        stcpNetworkRef.current,
        unirNetworkRef.current
      );
    };

    const ensureLayers = () => {
      clearFallbackTimer();

      const initialTrains = computeActiveTrains(
        simSecRef.current,
        visibleLinesRef.current
      );
      activeTrainsRef.current = initialTrains;

      const initialCpTrains = computeActiveCpTrains(
        simSecRef.current,
        visibleCpLinesRef.current
      );
      activeCpTrainsRef.current = initialCpTrains;

      const initStcp = computeCurrentStcp(simSecRef.current, Date.now());
      activeStcpRef.current = initStcp.vehicles;

      const initUnir = computeCurrentUnir(simSecRef.current, Date.now());
      activeUnirRef.current = initUnir.vehicles;

      ensureTransitLayers({
        map,
        networkVisibility: networkVisibilityRef.current,
        isDark: themeRef.current === "dark",
        visibleLines: visibleLinesRef.current,
        extraMetroStationIds: extraMetroStationIdsRef.current,
        visibleCpLines: visibleCpLinesRef.current,
        extraCpStationIds: extraCpStationIdsRef.current,
        visibleStcpLines: visibleStcpLinesRef.current,
        extraStcpStopIds: extraStcpStopIdsRef.current,
        visibleUnirLines: visibleUnirLinesRef.current,
        extraUnirStopIds: extraUnirStopIdsRef.current,
        initialTrains,
        initialCpTrains,
        initialStcpVehicles: initStcp.vehicles,
        initialUnirVehicles: initUnir.vehicles,
        stcpNetwork: stcpNetworkRef.current,
        unirNetwork: unirNetworkRef.current,
        selectedStationId: selectedStationRef.current,
        selectedTrainId: selectedTrainRef.current,
        selectedCpStationId: selectedCpStationRef.current,
        selectedCpTrainId: selectedCpTrainRef.current,
        selectedStcpStopId: selectedStcpStopRef.current,
        selectedStcpVehicleId: selectedStcpVehicleRef.current,
        selectedUnirStopId: selectedUnirStopRef.current,
        selectedUnirVehicleId: selectedUnirVehicleRef.current,
        userLocation: userLocationRef.current,
        plannedJourney: plannedJourneyRef.current,
        threeState: {
          getNetworkVisibility: () => networkVisibilityRef.current,
          getTheme: () => themeRef.current,
          getActiveTrains: () => activeTrainsRef.current,
          getActiveCpTrains: () => activeCpTrainsRef.current,
          getActiveStcpVehicles: () => activeStcpRef.current,
          getActiveUnirVehicles: () => activeUnirRef.current,
          getStcpNetwork: () => stcpNetworkRef.current,
          getUnirNetwork: () => unirNetworkRef.current,
        },
      });

      loadedRef.current = true;
      onMapReadyRef.current?.();
      onTickRef.current(simSecRef.current, initialTrains);
      onCpTickRef.current(simSecRef.current, initialCpTrains);
      onStcpTickRef.current(
        simSecRef.current,
        initStcp.vehicles,
        initStcp.effectiveSource
      );
      onUnirTickRef.current(
        simSecRef.current,
        initUnir.vehicles,
        initUnir.effectiveSource
      );
      syncFloatingLabel(true);
      startLoopIfVisible();
    };

    const handleStyleLoad = () => ensureLayers();
    const handleMapError = (e: { error?: unknown }) => {
      console.error("[MetroMap] MapLibre error:", e?.error ?? e);
    };

    fallbackTimer = setTimeout(() => {
      if (!loadedRef.current) applyFallbackStyle();
    }, 8000);

    const getActiveHitLayers = (): string[] => {
      const vis = networkVisibilityRef.current;
      const out: string[] = [];
      if (vis.metro) out.push("metro-trains-hit", "metro-stations-hit");
      if (vis.cp) out.push("cp-trains-hit", "cp-stations-hit");
      if (vis.stcp) out.push("stcp-vehicles-hit", "stcp-stops-hit");
      if (vis.unir) out.push("unir-vehicles-hit", "unir-stops-hit");
      return out.filter((id) => Boolean(map.getLayer(id)));
    };

    const handleClick = (e: MapLayerMouseEvent) => {
      if (!loadedRef.current) return;
      const layers = getActiveHitLayers();
      if (layers.length === 0) {
        onClearSelectionRef.current();
        return;
      }
      const features = map.queryRenderedFeatures(e.point, { layers });
      const tr = features.find((f) => f.layer.id === "metro-trains-hit");
      if (tr?.properties?.tripId) {
        onSelectTrainRef.current(String(tr.properties.tripId));
        return;
      }
      const ctr = features.find((f) => f.layer.id === "cp-trains-hit");
      if (ctr?.properties?.tripId) {
        onSelectCpTrainRef.current(String(ctr.properties.tripId));
        return;
      }
      const sv = features.find((f) => f.layer.id === "stcp-vehicles-hit");
      if (sv?.properties?.vehicleId) {
        onSelectStcpVehicleRef.current(String(sv.properties.vehicleId));
        return;
      }
      const uv = features.find((f) => f.layer.id === "unir-vehicles-hit");
      if (uv?.properties?.vehicleId) {
        onSelectUnirVehicleRef.current(String(uv.properties.vehicleId));
        return;
      }
      const ms = features.find((f) => f.layer.id === "metro-stations-hit");
      if (ms?.properties?.id) {
        onSelectStationRef.current(String(ms.properties.id));
        return;
      }
      const cs = features.find((f) => f.layer.id === "cp-stations-hit");
      if (cs?.properties?.id) {
        onSelectCpStationRef.current(String(cs.properties.id));
        return;
      }
      const ss = features.find((f) => f.layer.id === "stcp-stops-hit");
      if (ss?.properties?.id) {
        onSelectStcpStopRef.current(String(ss.properties.id));
        return;
      }
      const us = features.find((f) => f.layer.id === "unir-stops-hit");
      if (us?.properties?.id) {
        onSelectUnirStopRef.current(String(us.properties.id));
        return;
      }
      onClearSelectionRef.current();
    };

    const handleMouseMove = (e: MapLayerMouseEvent) => {
      if (!loadedRef.current) return;
      const queryLayers = getActiveHitLayers();
      const features =
        queryLayers.length > 0
          ? map.queryRenderedFeatures(e.point, { layers: queryLayers })
          : [];

      if (features.length > 0) {
        map.getCanvas().style.cursor = "pointer";
        const tr = features.find((f) => f.layer.id === "metro-trains-hit");
        if (tr?.properties?.tripId) {
          hoveredVehicleRef.current = String(tr.properties.tripId);
          setHoveredStopName(null);
          syncFloatingLabel();
          return;
        }
        const ctr = features.find((f) => f.layer.id === "cp-trains-hit");
        if (ctr?.properties?.tripId) {
          hoveredVehicleRef.current = String(ctr.properties.tripId);
          setHoveredStopName(null);
          syncFloatingLabel();
          return;
        }
        const sv = features.find((f) => f.layer.id === "stcp-vehicles-hit");
        if (sv?.properties?.vehicleId) {
          hoveredVehicleRef.current = String(sv.properties.vehicleId);
          setHoveredStopName(null);
          syncFloatingLabel();
          return;
        }
        const uv = features.find((f) => f.layer.id === "unir-vehicles-hit");
        if (uv?.properties?.vehicleId) {
          hoveredVehicleRef.current = String(uv.properties.vehicleId);
          setHoveredStopName(null);
          syncFloatingLabel();
          return;
        }
        hoveredVehicleRef.current = null;
        syncFloatingLabel();
        const ms = features.find((f) => f.layer.id === "metro-stations-hit");
        if (ms?.properties?.id) {
          const found = stationMap.get(String(ms.properties.id));
          if (found) {
            setHoveredStopName({ name: found.name, x: e.point.x, y: e.point.y });
            return;
          }
        }
        const cs = features.find((f) => f.layer.id === "cp-stations-hit");
        if (cs?.properties?.id) {
          const found = cpStationMap.get(String(cs.properties.id));
          if (found) {
            setHoveredStopName({ name: found.name, x: e.point.x, y: e.point.y });
            return;
          }
        }
        const ss = features.find((f) => f.layer.id === "stcp-stops-hit");
        if (ss?.properties?.id) {
          const found = stcpNetworkRef.current?.stopMap.get(
            String(ss.properties.id)
          );
          if (found) {
            setHoveredStopName({ name: found.name, x: e.point.x, y: e.point.y });
            return;
          }
        }
        const us = features.find((f) => f.layer.id === "unir-stops-hit");
        if (us?.properties?.id) {
          const found = unirNetworkRef.current?.stopMap.get(
            String(us.properties.id)
          );
          if (found) {
            setHoveredStopName({ name: found.name, x: e.point.x, y: e.point.y });
            return;
          }
        }
      } else {
        map.getCanvas().style.cursor = "";
        hoveredVehicleRef.current = null;
        syncFloatingLabel();
        setHoveredStopName(null);
      }
    };

    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = "";
      hoveredVehicleRef.current = null;
      setHoveredStopName(null);
      syncFloatingLabel();
    };

    const handleCameraMove = () => {
      const t = getFloatingTarget();
      if (t) positionFloatingDom(t.lng, t.lat);
    };

    const handleUserInteract = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent && followingVehicleIdRef.current) {
        onStopFollowingRef.current();
      }
    };

    const canvas = map.getCanvas();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    map.on("styleimagemissing", handleStyleImageMissing);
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
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      map.off("styleimagemissing", handleStyleImageMissing);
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

  // Switch basemap theme cleanly (light Positron ↔ dark Dark Matter)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (initialThemeMountRef.current) {
      initialThemeMountRef.current = false;
      return;
    }
    loadedRef.current = false;
    map.setStyle(
      theme === "dark" ? OPENFREEMAP_DARK_STYLE : OPENFREEMAP_LIGHT_STYLE
    );
  }, [theme]);

  // Switch layer visibility cleanly on mode or favorites filter toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    syncLayerVisibility(map, networkVisibility);
    hoveredVehicleRef.current = null;
    lastFloatingKeyRef.current = "";
    setHoveredStopName(null);
    setFloatingLabel(null);
    map.triggerRepaint();
  }, [networkVisibility]);

  // Toggle 2D / 3D perspective smoothly (without resetting camera position)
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
    const stationSrc = map.getSource("metro-stations") as
      | GeoJSONSource
      | undefined;
    if (stationSrc) {
      stationSrc.setData(
        buildStationsGeoJson(visibleLines, extraMetroStationIds)
      );
    }
    const active = computeActiveTrains(simSecRef.current, visibleLines);
    activeTrainsRef.current = active;
    const trainSrc = map.getSource("metro-trains") as GeoJSONSource | undefined;
    if (trainSrc) trainSrc.setData(buildTrainsPointsGeoJson(active));
    onTickRef.current(simSecRef.current, active);
    map.triggerRepaint();
  }, [visibleLines, extraMetroStationIds]);

  // Sync STCP network geometry when lazy-loaded
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current || !stcpNetwork) return;
    const linesSrc = map.getSource("stcp-lines") as GeoJSONSource | undefined;
    if (linesSrc) linesSrc.setData(buildBusLinesGeoJson(stcpNetwork));
    const stopsSrc = map.getSource("stcp-stops") as GeoJSONSource | undefined;
    if (stopsSrc) {
      stopsSrc.setData(
        buildBusStopsGeoJson(
          stcpNetwork,
          visibleStcpLinesRef.current,
          extraStcpStopIdsRef.current
        )
      );
    }
    map.triggerRepaint();
  }, [stcpNetwork]);

  // Sync UNIR network geometry when lazy-loaded
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current || !unirNetwork) return;
    const linesSrc = map.getSource("unir-lines") as GeoJSONSource | undefined;
    if (linesSrc) linesSrc.setData(buildBusLinesGeoJson(unirNetwork));
    const stopsSrc = map.getSource("unir-stops") as GeoJSONSource | undefined;
    if (stopsSrc) {
      stopsSrc.setData(
        buildBusStopsGeoJson(
          unirNetwork,
          visibleUnirLinesRef.current,
          extraUnirStopIdsRef.current
        )
      );
    }
    map.triggerRepaint();
  }, [unirNetwork]);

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
    if (stopsSrc) {
      stopsSrc.setData(
        buildBusStopsGeoJson(stcpNetwork, visibleStcpLines, extraStcpStopIds)
      );
    }

    let vehicles: BusVehicle[] = [];
    let effectiveSource: BusDataSource = "schedule_sim";

    if (stcpNetwork && visibleStcpLines.size > 0) {
      if (stcpSource === "live_gps" && liveStcpVehicles.length > 0) {
        const elapsedSec =
          stcpFetchedAtMs > 0
            ? Math.max(0, (Date.now() - stcpFetchedAtMs) / 1000)
            : 0;
        const mapped = stcpNetwork.mapLiveVehicles(
          liveStcpVehicles,
          visibleStcpLines,
          elapsedSec,
          prevStcpPositionsRef.current,
          simSecRef.current
        );
        if (mapped.length > 0) {
          vehicles = mapped;
          effectiveSource = "live_gps";
        } else {
          vehicles = stcpNetwork.computeSimulatedVehicles(
            simSecRef.current,
            visibleStcpLines
          );
        }
      } else {
        vehicles = stcpNetwork.computeSimulatedVehicles(
          simSecRef.current,
          visibleStcpLines
        );
      }
    }

    activeStcpRef.current = vehicles;
    lastRenderedStcpRef.current = vehicles;
    const busSrc = map.getSource("stcp-vehicles") as GeoJSONSource | undefined;
    if (busSrc) {
      busSrc.setData(buildBusVehiclesGeoJson("stcp", stcpNetwork, vehicles));
    }
    onStcpTickRef.current(simSecRef.current, vehicles, effectiveSource);
    map.triggerRepaint();
  }, [stcpNetwork, visibleStcpLines, extraStcpStopIds, liveStcpVehicles, stcpFetchedAtMs, stcpSource]);

  // Sync UNIR line filters & simulated vehicles
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const filter: maplibregl.FilterSpecification = [
      "in",
      ["get", "lineId"],
      ["literal", [...visibleUnirLines]],
    ];
    for (const id of ["unir-lines-base", "unir-lines-core"]) {
      if (map.getLayer(id)) map.setFilter(id, filter);
    }
    const stopsSrc = map.getSource("unir-stops") as GeoJSONSource | undefined;
    if (stopsSrc) {
      stopsSrc.setData(
        buildBusStopsGeoJson(unirNetwork, visibleUnirLines, extraUnirStopIds)
      );
    }
    let vehicles: BusVehicle[] = [];
    let effectiveSource: BusDataSource = "schedule_sim";
    if (unirNetwork && visibleUnirLines.size > 0) {
      if (
        unirSourceRef.current === "live_gps" &&
        liveUnirVehiclesRef.current.length > 0
      ) {
        const elapsedSec =
          unirFetchedAtMsRef.current > 0
            ? Math.max(0, (Date.now() - unirFetchedAtMsRef.current) / 1000)
            : 0;
        const mapped = unirNetwork.mapLiveVehicles(
          liveUnirVehiclesRef.current,
          visibleUnirLines,
          elapsedSec,
          prevUnirPositionsRef.current,
          simSecRef.current
        );
        if (mapped.length > 0) {
          vehicles = mapped;
          effectiveSource = "live_gps";
        }
      }
      if (vehicles.length === 0) {
        vehicles = unirNetwork.computeSimulatedVehicles(
          simSecRef.current,
          visibleUnirLines
        );
      }
      lastRenderedUnirRef.current = vehicles;
    }
    activeUnirRef.current = vehicles;
    const busSrc = map.getSource("unir-vehicles") as GeoJSONSource | undefined;
    if (busSrc) {
      busSrc.setData(buildBusVehiclesGeoJson("unir", unirNetwork, vehicles));
    }
    onUnirTickRef.current(simSecRef.current, vehicles, effectiveSource);
    map.triggerRepaint();
  }, [unirNetwork, visibleUnirLines, extraUnirStopIds, liveUnirVehicles, unirFetchedAtMs, unirSource]);

  // Sync CP line filters
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const filter: maplibregl.FilterSpecification = [
      "in",
      ["get", "lineId"],
      ["literal", [...visibleCpLines]],
    ];
    for (const id of ["cp-lines-base", "cp-lines-core"]) {
      if (map.getLayer(id)) map.setFilter(id, filter);
    }
    const stationSrc = map.getSource("cp-stations") as
      | GeoJSONSource
      | undefined;
    if (stationSrc) {
      stationSrc.setData(
        buildCpStationsGeoJson(visibleCpLines, extraCpStationIds)
      );
    }
    const active = computeActiveCpTrains(simSecRef.current, visibleCpLines);
    activeCpTrainsRef.current = active;
    const trainSrc = map.getSource("cp-trains") as GeoJSONSource | undefined;
    if (trainSrc) trainSrc.setData(buildCpTrainsPointsGeoJson(active));
    onCpTickRef.current(simSecRef.current, active);
    map.triggerRepaint();
  }, [visibleCpLines, extraCpStationIds]);

  // Sync user GPS blue dot
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const src = map.getSource("user-location") as GeoJSONSource | undefined;
    if (src) src.setData(buildUserLocationGeoJson(userLocation));
  }, [userLocation]);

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
    if (map.getLayer("cp-stations-selected")) {
      map.setFilter("cp-stations-selected", [
        "==",
        ["get", "id"],
        selectedCpStationId ?? "",
      ]);
    }
  }, [selectedCpStationId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    if (map.getLayer("cp-trains-selected")) {
      map.setFilter("cp-trains-selected", [
        "==",
        ["get", "tripId"],
        selectedCpTrainId ?? "",
      ]);
    }
  }, [selectedCpTrainId]);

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

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    if (map.getLayer("unir-vehicles-selected")) {
      map.setFilter("unir-vehicles-selected", [
        "==",
        ["get", "vehicleId"],
        selectedUnirVehicleId ?? "",
      ]);
    }
  }, [selectedUnirVehicleId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    if (map.getLayer("unir-stops-selected")) {
      map.setFilter("unir-stops-selected", [
        "==",
        ["get", "id"],
        selectedUnirStopId ?? "",
      ]);
    }
  }, [selectedUnirStopId]);

  useEffect(() => {
    plannedJourneyRef.current = plannedJourney;
    const map = mapRef.current;
    if (!map || !loadedRef.current) return;
    const geo = buildPlannedJourneyGeoJson(plannedJourney);
    const linesSrc = map.getSource("planned-journey-lines") as GeoJSONSource | undefined;
    const ptsSrc = map.getSource("planned-journey-points") as GeoJSONSource | undefined;
    if (linesSrc) linesSrc.setData(geo.linesGeoJson);
    if (ptsSrc) ptsSrc.setData(geo.pointsGeoJson);
  }, [plannedJourney]);

  // Handle flyTo requests — reads is3D via ref so toggling 2D/3D never re-flies to an old target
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
      pitch: flyToRequest.pitch ?? (is3DRef.current ? 56 : 0),
      bearing: flyToRequest.bearing ?? (is3DRef.current ? -15 : 0),
      padding,
      speed: 1.35,
      curve: 1.25,
      essential: true,
    });
  }, [flyToRequest]);

  // Handle fitBounds requests — reads is3D via ref so toggling 2D/3D never re-fits to an old line
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitBoundsRequest) return;
    const isMobile =
      typeof window !== "undefined" && window.innerWidth < 768;
    map.fitBounds(fitBoundsRequest.bounds, {
      padding: isMobile
        ? { top: 110, bottom: 260, left: 32, right: 32 }
        : { top: 70, bottom: 90, left: 390, right: 60 },
      pitch: is3DRef.current ? 50 : 0,
      bearing: is3DRef.current ? -15 : 0,
      duration: 850,
      maxZoom: 14.8,
    });
  }, [fitBoundsRequest]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {hoveredStopName && !floatingLabel && (
        <div
          className="pointer-events-none absolute z-20 hidden -translate-x-1/2 -translate-y-full rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-medium text-slate-800 shadow-md backdrop-blur-md md:block dark:bg-slate-900/95 dark:text-slate-100"
          style={{ left: hoveredStopName.x, top: hoveredStopName.y - 14 }}
        >
          {hoveredStopName.name}
        </div>
      )}

      {floatingLabel && (
        <div
          ref={floatingLabelElRef}
          className="pointer-events-none absolute top-0 left-0 z-[25] flex max-w-[90vw] flex-col items-start gap-0.5 rounded-2xl bg-white/95 px-2.5 py-1 text-xs font-medium text-slate-800 shadow-md backdrop-blur-md will-change-transform dark:bg-slate-900/95 dark:text-slate-100 dark:ring-1 dark:ring-white/10"
        >
          <div className="flex items-center gap-1.5">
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
            <span className="whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100">
              {floatingLabel.stationName}
            </span>
            <span className="text-slate-400">·</span>
            <span className="whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
              {floatingLabel.subtitle}
            </span>
          </div>
          {floatingLabel.fleetCaption && (
            <div className="pl-1 text-[10px] font-medium whitespace-nowrap text-slate-500 dark:text-slate-400">
              {floatingLabel.fleetCaption}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
