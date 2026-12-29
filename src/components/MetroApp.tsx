"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import Image from "next/image";
import {
  getLocalDaySeconds,
  getUpcomingDepartures,
  lineMap,
  PORTO_CENTER,
  stationMap,
  stations,
} from "@/lib/metro-engine";
import {
  allStcpStops,
  haversineMeters,
  stcpLineMap,
  stcpLines,
  stcpStopMap,
} from "@/lib/stcp-engine";
import Sidebar, { type FavoriteEntry } from "@/components/Sidebar";
import BottomBar from "@/components/BottomBar";
import DetailPanel from "@/components/DetailPanel";
import NearbyModal, { type NearbyCandidate } from "@/components/NearbyModal";
import ServiceAlertBanner from "@/components/ServiceAlertBanner";
import {
  ALL_LINE_IDS,
  type ActiveTrain,
  type FlyToRequest,
  type LineId,
  type Station,
} from "@/types/metro";
import {
  DEFAULT_ACTIVE_STCP_LINES,
  STCP_GROUP_MAP,
  type RawLiveStcpVehicle,
  type StcpDataSource,
  type StcpGroupId,
  type StcpStopWithLines,
  type StcpVehicle,
  type StcpVehiclesApiResponse,
  type TransitMode,
} from "@/types/stcp";

const MetroMap = dynamic(() => import("@/components/MetroMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#eef2f6] text-slate-600">
      <Image
        src="/metroportologo.svg"
        alt="Transportes do Porto"
        width={48}
        height={48}
        unoptimized
        className="h-12 w-12 rounded-xl shadow-sm"
      />
      <div className="flex items-center gap-2 text-sm font-medium">
        <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
        <span>A carregar mapa 3D…</span>
      </div>
    </div>
  ),
});

export default function MetroApp() {
  const [mode, setMode] = useState<TransitMode>("metro");
  const [visibleLines, setVisibleLines] = useState<Set<LineId>>(
    () => new Set(ALL_LINE_IDS)
  );
  const [visibleStcpLines, setVisibleStcpLines] = useState<Set<string>>(
    () => new Set(DEFAULT_ACTIVE_STCP_LINES)
  );
  const [liveStcpVehicles, setLiveStcpVehicles] = useState<RawLiveStcpVehicle[]>(
    []
  );
  const [stcpFetchedAtMs, setStcpFetchedAtMs] = useState<number>(0);
  const [stcpLastLiveMs, setStcpLastLiveMs] = useState<number>(0);
  const [stcpApiFailed, setStcpApiFailed] = useState<boolean>(false);
  const [metroLastTickMs, setMetroLastTickMs] = useState<number>(0);
  const [stcpApiSource, setStcpApiSource] =
    useState<StcpDataSource>("schedule_sim");
  const [effectiveStcpSource, setEffectiveStcpSource] =
    useState<StcpDataSource>("schedule_sim");

  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    null
  );
  const [selectedTrainId, setSelectedTrainId] = useState<string | null>(null);
  const [selectedStcpVehicleId, setSelectedStcpVehicleId] = useState<
    string | null
  >(null);
  const [selectedStcpStopId, setSelectedStcpStopId] = useState<string | null>(
    null
  );
  const [selectedStcpLineId, setSelectedStcpLineId] = useState<string | null>(
    null
  );

  const [locating, setLocating] = useState(false);
  const [nearbyCandidates, setNearbyCandidates] = useState<NearbyCandidate[]>(
    []
  );
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<FavoriteEntry[]>([]);

  const [is3D, setIs3D] = useState<boolean>(true);
  const [simClockSec, setSimClockSec] = useState<number | null>(null);
  const [activeTrains, setActiveTrains] = useState<ActiveTrain[]>([]);
  const [activeStcpVehicles, setActiveStcpVehicles] = useState<StcpVehicle[]>(
    []
  );
  const [flyToRequest, setFlyToRequest] = useState<FlyToRequest | null>(null);
  const flyNonceRef = useRef(0);
  const urlHydratedRef = useRef(false);

  const triggerFlyTo = useCallback(
    (lng: number, lat: number, zoom?: number, offsetForSheet = false) => {
      flyNonceRef.current += 1;
      setFlyToRequest({
        lng,
        lat,
        zoom,
        offsetForSheet,
        nonce: flyNonceRef.current,
      });
    },
    []
  );

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const nowMs = Date.now();
      setSimClockSec(getLocalDaySeconds());
      setMetroLastTickMs(nowMs);
      try {
        const raw = localStorage.getItem("transportes_porto_favorites_v1");
        if (raw) {
          const parsed = JSON.parse(raw) as FavoriteEntry[];
          if (Array.isArray(parsed)) setFavorites(parsed);
        }
      } catch {
        // Ignore storage errors
      }

      // Hydrate selection from URL query params (Metro & STCP)
      try {
        const params = new URLSearchParams(window.location.search);
        const modeParam = params.get("mode")?.toLowerCase();
        const lineParam = params.get("line")?.trim();
        const stationParam = params.get("station")?.trim();
        const stopParam = params.get("stop")?.trim();

        if (modeParam === "stcp" || stopParam) {
          setMode("stcp");
          if (stopParam) {
            const upper = stopParam.toUpperCase();
            const found = allStcpStops.find(
              (s) => s.code.toUpperCase() === upper || s.id === stopParam
            );
            if (found) {
              setSelectedStcpStopId(found.id);
              setVisibleStcpLines((prev) => {
                if (found.lines.some((l) => prev.has(l))) return prev;
                const next = new Set(prev);
                found.lines.forEach((l) => next.add(l));
                return next;
              });
              triggerFlyTo(found.lng, found.lat, 14.6, true);
            }
          } else if (lineParam) {
            const line = stcpLineMap.get(lineParam.toUpperCase());
            if (line) {
              setSelectedStcpLineId(line.id);
              setVisibleStcpLines(new Set([line.id]));
              if (line.stops.length > 0) {
                const mid = line.stops[Math.floor(line.stops.length / 2)];
                triggerFlyTo(mid.lng, mid.lat, 12.9, true);
              }
            }
          }
        } else if (modeParam === "metro" || stationParam || lineParam) {
          setMode("metro");
          if (stationParam) {
            const lower = stationParam.toLowerCase();
            const st =
              stationMap.get(stationParam) ??
              stations.find(
                (s) =>
                  s.id.toLowerCase() === lower ||
                  s.name.toLowerCase() === lower
              );
            if (st) {
              setSelectedStationId(st.id);
              setVisibleLines((prev) => {
                if (st.lines.some((l) => prev.has(l))) return prev;
                const next = new Set(prev);
                st.lines.forEach((l) => next.add(l));
                return next;
              });
              triggerFlyTo(st.lng, st.lat, 14.3, true);
            }
          } else if (lineParam) {
            const upper = lineParam.toUpperCase() as LineId;
            if (ALL_LINE_IDS.includes(upper)) {
              setVisibleLines(new Set([upper]));
              const line = lineMap.get(upper);
              if (line && line.shape.length > 0) {
                const mid = line.shape[Math.floor(line.shape.length / 2)];
                triggerFlyTo(mid[0], mid[1], 12.6, false);
              }
            }
          }
        }
      } catch {
        // Ignore URL parsing errors
      }
      urlHydratedRef.current = true;
    });
    return () => cancelAnimationFrame(id);
  }, [triggerFlyTo]);

  const favoriteIds = useMemo(
    () => new Set(favorites.filter((f) => f.mode === mode).map((f) => f.id)),
    [favorites, mode]
  );

  const handleToggleFavorite = useCallback(
    (id: string, name: string, code?: string) => {
      setFavorites((prev) => {
        const exists = prev.some((f) => f.mode === mode && f.id === id);
        const next = exists
          ? prev.filter((f) => !(f.mode === mode && f.id === id))
          : [{ id, mode, name, code }, ...prev];
        try {
          localStorage.setItem(
            "transportes_porto_favorites_v1",
            JSON.stringify(next)
          );
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    },
    [mode]
  );

  // Poll /api/stcp/vehicles every 10s while in STCP mode
  useEffect(() => {
    if (mode !== "stcp") return;
    let cancelled = false;

    const fetchStcp = async () => {
      try {
        const res = await fetch("/api/stcp/vehicles", { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) {
            setStcpApiFailed(true);
            setStcpApiSource("schedule_sim");
            setLiveStcpVehicles([]);
          }
          return;
        }
        const data = (await res.json()) as StcpVehiclesApiResponse;
        if (cancelled) return;
        if (
          data.source === "live_gps" &&
          Array.isArray(data.vehicles) &&
          data.vehicles.length > 0
        ) {
          const nowMs = Date.now();
          setStcpApiSource("live_gps");
          setStcpFetchedAtMs(nowMs);
          setStcpLastLiveMs(nowMs);
          setStcpApiFailed(false);
          setLiveStcpVehicles(data.vehicles);
        } else {
          setStcpApiFailed(true);
          setStcpApiSource("schedule_sim");
          setLiveStcpVehicles([]);
        }
      } catch {
        if (!cancelled) {
          setStcpApiFailed(true);
          setStcpApiSource("schedule_sim");
          setLiveStcpVehicles([]);
        }
      }
    };

    fetchStcp();
    const interval = setInterval(fetchStcp, 10_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [mode]);

  const showGeoNotice = useCallback((msg: string) => {
    setGeoNotice(msg);
    setTimeout(() => {
      setGeoNotice((cur) => (cur === msg ? null : cur));
    }, 4000);
  }, []);

  const clearAllSelections = useCallback(() => {
    setSelectedStationId(null);
    setSelectedTrainId(null);
    setSelectedStcpVehicleId(null);
    setSelectedStcpStopId(null);
    setSelectedStcpLineId(null);
  }, []);

  const handleTick = useCallback((simSec: number, trains: ActiveTrain[]) => {
    setSimClockSec(simSec);
    setActiveTrains(trains);
    setMetroLastTickMs(Date.now());
  }, []);

  const handleStcpTick = useCallback(
    (simSec: number, vehicles: StcpVehicle[], effSource: StcpDataSource) => {
      setSimClockSec(simSec);
      setActiveStcpVehicles(vehicles);
      setEffectiveStcpSource(effSource);
    },
    []
  );

  const handleChangeMode = useCallback(
    (nextMode: TransitMode) => {
      setMode(nextMode);
      clearAllSelections();
      setNearbyCandidates([]);
    },
    [clearAllSelections]
  );

  const handleToggleLine = useCallback((lineId: LineId) => {
    setVisibleLines((prev) => {
      const next = new Set(prev);
      if (next.has(lineId)) {
        if (next.size === 1) return new Set(ALL_LINE_IDS);
        next.delete(lineId);
      } else {
        next.add(lineId);
      }
      return next;
    });
  }, []);

  const handleResetLines = useCallback(() => {
    setVisibleLines(new Set(ALL_LINE_IDS));
  }, []);

  // Select/activate all lines of a STCP group
  const handleSelectStcpGroup = useCallback(
    (groupId: StcpGroupId, forceActivate = false) => {
      const group = STCP_GROUP_MAP.get(groupId);
      if (!group) return;
      setSelectedStcpVehicleId(null);
      setSelectedStcpStopId(null);
      setSelectedStcpLineId(null);
      setVisibleStcpLines((prev) => {
        const allSelected =
          prev.size === group.lineIds.length &&
          group.lineIds.every((id) => prev.has(id));
        if (!forceActivate && allSelected) {
          return new Set(DEFAULT_ACTIVE_STCP_LINES);
        }
        return new Set(group.lineIds);
      });
    },
    []
  );

  // Focusing an individual STCP line highlights it AND opens its ordered stops list
  const handleFocusStcpLine = useCallback(
    (lineId: string) => {
      setSelectedStationId(null);
      setSelectedTrainId(null);
      setSelectedStcpVehicleId(null);
      setSelectedStcpStopId(null);
      setSelectedStcpLineId(lineId);
      setVisibleStcpLines(new Set([lineId]));

      const line = stcpLineMap.get(lineId);
      if (line && line.stops.length > 0) {
        const mid = line.stops[Math.floor(line.stops.length / 2)];
        triggerFlyTo(mid.lng, mid.lat, 12.9, true);
      }
    },
    [triggerFlyTo]
  );

  const handleResetStcpLines = useCallback(() => {
    setSelectedStcpLineId(null);
    setVisibleStcpLines(new Set(DEFAULT_ACTIVE_STCP_LINES));
  }, []);

  const handleSelectStation = useCallback(
    (stationId: string) => {
      const st = stationMap.get(stationId);
      setSelectedTrainId(null);
      setSelectedStcpVehicleId(null);
      setSelectedStcpStopId(null);
      setSelectedStcpLineId(null);
      setSelectedStationId(stationId);
      if (st) {
        setVisibleLines((prev) => {
          if (st.lines.some((l) => prev.has(l))) return prev;
          const next = new Set(prev);
          st.lines.forEach((l) => next.add(l));
          return next;
        });
        if (typeof window !== "undefined" && window.innerWidth < 768) {
          triggerFlyTo(st.lng, st.lat, undefined, true);
        }
      }
    },
    [triggerFlyTo]
  );

  const handlePickStation = useCallback(
    (station: Station) => {
      handleSelectStation(station.id);
      triggerFlyTo(station.lng, station.lat, 14.3, true);
    },
    [handleSelectStation, triggerFlyTo]
  );

  const handleSelectTrain = useCallback(
    (tripId: string) => {
      clearAllSelections();
      setSelectedTrainId(tripId);
      const tr = activeTrains.find((t) => t.tripId === tripId);
      if (tr) triggerFlyTo(tr.lng, tr.lat, 14.2, true);
    },
    [activeTrains, clearAllSelections, triggerFlyTo]
  );

  const handleSelectStcpVehicle = useCallback(
    (vehicleId: string) => {
      clearAllSelections();
      setSelectedStcpVehicleId(vehicleId);
      const v = activeStcpVehicles.find((b) => b.id === vehicleId);
      if (v) triggerFlyTo(v.lng, v.lat, 14.4, true);
    },
    [activeStcpVehicles, clearAllSelections, triggerFlyTo]
  );

  const handleSelectStcpStop = useCallback(
    (stopId: string) => {
      clearAllSelections();
      setSelectedStcpStopId(stopId);
      const stop = stcpStopMap.get(stopId);
      if (stop && typeof window !== "undefined" && window.innerWidth < 768) {
        triggerFlyTo(stop.lng, stop.lat, undefined, true);
      }
    },
    [clearAllSelections, triggerFlyTo]
  );

  const handlePickStcpStop = useCallback(
    (stop: StcpStopWithLines) => {
      handleSelectStcpStop(stop.id);
      setVisibleStcpLines((prev) => {
        if (stop.lines.some((l) => prev.has(l))) return prev;
        const next = new Set(prev);
        stop.lines.forEach((l) => next.add(l));
        return next;
      });
      triggerFlyTo(stop.lng, stop.lat, 14.6, true);
    },
    [handleSelectStcpStop, triggerFlyTo]
  );

  const handlePickStcpStopById = useCallback(
    (stopId: string) => {
      const st = stcpStopMap.get(stopId);
      if (st) handlePickStcpStop(st);
    },
    [handlePickStcpStop]
  );

  // Geolocation: find nearest Metro station or STCP stop
  const handleFindNearest = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      showGeoNotice("Geolocalização não disponível neste navegador.");
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;

        if (mode === "metro") {
          const ranked: NearbyCandidate[] = stations
            .map((s) => ({
              id: s.id,
              name: s.name,
              lines: s.lines,
              distanceM: Math.round(
                haversineMeters(longitude, latitude, s.lng, s.lat)
              ),
              lat: s.lat,
              lng: s.lng,
            }))
            .sort((a, b) => a.distanceM - b.distanceM);

          const closest = ranked[0];
          const nearby = ranked.filter(
            (r) =>
              r.distanceM <= 150 || r.distanceM - closest.distanceM <= 150
          );

          if (nearby.length > 1) {
            setNearbyCandidates(nearby.slice(0, 6));
          } else if (closest) {
            const st = stationMap.get(closest.id);
            if (st) handlePickStation(st);
          }
        } else {
          const ranked: NearbyCandidate[] = allStcpStops
            .map((s) => ({
              id: s.id,
              name: s.name,
              code: s.code,
              lines: s.lines,
              distanceM: Math.round(
                haversineMeters(longitude, latitude, s.lng, s.lat)
              ),
              lat: s.lat,
              lng: s.lng,
            }))
            .sort((a, b) => a.distanceM - b.distanceM);

          const closest = ranked[0];
          const nearby = ranked.filter(
            (r) =>
              r.distanceM <= 150 || r.distanceM - closest.distanceM <= 150
          );

          if (nearby.length > 1) {
            setNearbyCandidates(nearby.slice(0, 8));
          } else if (closest) {
            handlePickStcpStopById(closest.id);
          }
        }
      },
      () => {
        setLocating(false);
        showGeoNotice(
          "Não foi possível obter a localização. Verifica as permissões do browser."
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 }
    );
  }, [mode, handlePickStation, handlePickStcpStopById, showGeoNotice]);

  const handleSelectNearbyCandidate = useCallback(
    (item: NearbyCandidate) => {
      setNearbyCandidates([]);
      if (mode === "metro") {
        const st = stationMap.get(item.id);
        if (st) handlePickStation(st);
      } else {
        handlePickStcpStopById(item.id);
      }
    },
    [mode, handlePickStation, handlePickStcpStopById]
  );

  const handlePickFavorite = useCallback(
    (fav: FavoriteEntry) => {
      if (fav.mode === "metro") {
        const st = stationMap.get(fav.id);
        if (st) handlePickStation(st);
      } else {
        handlePickStcpStopById(fav.id);
      }
    },
    [handlePickStation, handlePickStcpStopById]
  );

  const handleCenterPorto = useCallback(() => {
    triggerFlyTo(PORTO_CENTER.lng, PORTO_CENTER.lat, PORTO_CENTER.zoom, false);
  }, [triggerFlyTo]);

  const handleCenterOn = useCallback(
    (lng: number, lat: number, zoom = 14.3) => {
      triggerFlyTo(lng, lat, zoom, true);
    },
    [triggerFlyTo]
  );

  const handleToggle3D = useCallback(() => {
    setIs3D((prev) => !prev);
  }, []);

  const lineCounts = useMemo(() => {
    const counts: Record<LineId, number> = {
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      E: 0,
      F: 0,
    };
    for (const tr of activeTrains) counts[tr.lineId] += 1;
    return counts;
  }, [activeTrains]);

  const stcpLineCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const l of stcpLines) counts[l.id] = 0;
    for (const v of activeStcpVehicles) {
      counts[v.lineId] = (counts[v.lineId] ?? 0) + 1;
    }
    return counts;
  }, [activeStcpVehicles]);

  const selectedStation = useMemo(
    () => (selectedStationId ? stationMap.get(selectedStationId) ?? null : null),
    [selectedStationId]
  );
  const selectedTrain = useMemo(
    () =>
      selectedTrainId
        ? activeTrains.find((t) => t.tripId === selectedTrainId) ?? null
        : null,
    [selectedTrainId, activeTrains]
  );
  const selectedStcpVehicle = useMemo(
    () =>
      selectedStcpVehicleId
        ? activeStcpVehicles.find((b) => b.id === selectedStcpVehicleId) ?? null
        : null,
    [selectedStcpVehicleId, activeStcpVehicles]
  );
  const selectedStcpStop = useMemo(
    () =>
      selectedStcpStopId ? stcpStopMap.get(selectedStcpStopId) ?? null : null,
    [selectedStcpStopId]
  );
  const selectedStcpLine = useMemo(
    () =>
      selectedStcpLineId ? stcpLineMap.get(selectedStcpLineId) ?? null : null,
    [selectedStcpLineId]
  );
  const stcpVehiclesAtStop = useMemo(() => {
    if (!selectedStcpStop) return [];
    return activeStcpVehicles.filter((v) =>
      selectedStcpStop.lines.includes(v.lineId)
    );
  }, [selectedStcpStop, activeStcpVehicles]);
  const stcpVehiclesOnLine = useMemo(() => {
    if (!selectedStcpLine) return [];
    return activeStcpVehicles.filter((v) => v.lineId === selectedStcpLine.id);
  }, [selectedStcpLine, activeStcpVehicles]);

  const upcomingDepartures = useMemo(() => {
    if (!selectedStationId || simClockSec === null) return [];
    return getUpcomingDepartures(selectedStationId, simClockSec, visibleLines, 3);
  }, [selectedStationId, simClockSec, visibleLines]);

  const isSheetOpen = Boolean(
    selectedStation ||
      selectedTrain ||
      selectedStcpVehicle ||
      selectedStcpStop ||
      selectedStcpLine
  );

  // Sync active mode / selection to URL query params without polluting history
  useEffect(() => {
    if (!urlHydratedRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (mode === "metro") {
      if (selectedStationId) {
        params.set("mode", "metro");
        params.set("station", selectedStationId);
      } else if (selectedTrain) {
        params.set("mode", "metro");
        params.set("line", selectedTrain.lineId);
      } else if (visibleLines.size === 1) {
        params.set("mode", "metro");
        params.set("line", [...visibleLines][0]);
      }
    } else {
      params.set("mode", "stcp");
      if (selectedStcpStop) {
        params.set("stop", selectedStcpStop.code);
      } else if (selectedStcpLine) {
        params.set("line", selectedStcpLine.id);
      } else if (selectedStcpVehicle) {
        params.set("line", selectedStcpVehicle.lineId);
      } else if (visibleStcpLines.size === 1) {
        params.set("line", [...visibleStcpLines][0]);
      }
    }
    const qs = params.toString();
    const nextUrl = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [
    mode,
    selectedStationId,
    selectedTrain,
    visibleLines,
    selectedStcpStop,
    selectedStcpLine,
    selectedStcpVehicle,
    visibleStcpLines,
  ]);

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#eef2f6] text-slate-900 select-none">
      <ServiceAlertBanner mode={mode} />

      <MetroMap
        mode={mode}
        visibleLines={visibleLines}
        visibleStcpLines={visibleStcpLines}
        liveStcpVehicles={liveStcpVehicles}
        stcpFetchedAtMs={stcpFetchedAtMs}
        stcpSource={stcpApiSource}
        selectedStationId={selectedStationId}
        selectedTrainId={selectedTrainId}
        selectedStcpVehicleId={selectedStcpVehicleId}
        selectedStcpStopId={selectedStcpStopId}
        is3D={is3D}
        flyToRequest={flyToRequest}
        onSelectStation={handleSelectStation}
        onSelectTrain={handleSelectTrain}
        onSelectStcpVehicle={handleSelectStcpVehicle}
        onSelectStcpStop={handleSelectStcpStop}
        onClearSelection={clearAllSelections}
        onTick={handleTick}
        onStcpTick={handleStcpTick}
      />

      <Sidebar
        mode={mode}
        favorites={favorites}
        onPickFavorite={handlePickFavorite}
        onChangeMode={handleChangeMode}
        activeTrainCount={activeTrains.length}
        lineCounts={lineCounts}
        visibleLines={visibleLines}
        onToggleLine={handleToggleLine}
        onResetLines={handleResetLines}
        onPickStation={handlePickStation}
        activeStcpCount={activeStcpVehicles.length}
        stcpLineCounts={stcpLineCounts}
        visibleStcpLines={visibleStcpLines}
        onSelectStcpGroup={handleSelectStcpGroup}
        onFocusStcpLine={handleFocusStcpLine}
        onResetStcpLines={handleResetStcpLines}
        onPickStcpStop={handlePickStcpStop}
      />

      <DetailPanel
        station={selectedStation}
        departures={upcomingDepartures}
        train={selectedTrain}
        stcpVehicle={selectedStcpVehicle}
        stcpStop={selectedStcpStop}
        stcpVehiclesAtStop={stcpVehiclesAtStop}
        stcpLine={selectedStcpLine}
        stcpVehiclesOnLine={stcpVehiclesOnLine}
        favoriteIds={favoriteIds}
        onToggleFavorite={handleToggleFavorite}
        onClose={clearAllSelections}
        onSelectTrain={handleSelectTrain}
        onSelectStation={(id) => {
          const st = stationMap.get(id);
          if (st) handlePickStation(st);
        }}
        onSelectStcpVehicle={handleSelectStcpVehicle}
        onPickStcpStopById={handlePickStcpStopById}
        onCenterOn={handleCenterOn}
      />

      <BottomBar
        mode={mode}
        stcpSource={effectiveStcpSource}
        stcpLastLiveMs={stcpLastLiveMs}
        stcpApiFailed={stcpApiFailed}
        metroLastTickMs={metroLastTickMs}
        simClockSec={simClockSec}
        is3D={is3D}
        locating={locating}
        onFindNearest={handleFindNearest}
        onToggle3D={handleToggle3D}
        onCenterPorto={handleCenterPorto}
        isSheetOpen={isSheetOpen}
      />

      {geoNotice && (
        <div className="fixed bottom-20 left-1/2 z-40 -translate-x-1/2 rounded-full border border-amber-200 bg-white/95 px-4 py-2 text-xs font-semibold text-amber-800 shadow-lg backdrop-blur-md">
          {geoNotice}
        </div>
      )}

      <NearbyModal
        mode={mode}
        candidates={nearbyCandidates}
        onSelect={handleSelectNearbyCandidate}
        onClose={() => setNearbyCandidates([])}
      />
    </main>
  );
}
