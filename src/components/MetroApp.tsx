"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import Image from "next/image";
import {
  getLocalDaySeconds,
  getUpcomingDepartures,
  PORTO_CENTER,
  stationMap,
} from "@/lib/metro-engine";
import { stcpLineMap, stcpLines, stcpStopMap } from "@/lib/stcp-engine";
import Sidebar from "@/components/Sidebar";
import BottomBar from "@/components/BottomBar";
import DetailPanel from "@/components/DetailPanel";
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

  const [is3D, setIs3D] = useState<boolean>(true);
  const [simClockSec, setSimClockSec] = useState<number | null>(null);
  const [activeTrains, setActiveTrains] = useState<ActiveTrain[]>([]);
  const [activeStcpVehicles, setActiveStcpVehicles] = useState<StcpVehicle[]>(
    []
  );
  const [flyToRequest, setFlyToRequest] = useState<FlyToRequest | null>(null);
  const flyNonceRef = useRef(0);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setSimClockSec(getLocalDaySeconds());
    });
    return () => cancelAnimationFrame(id);
  }, []);

  // Poll /api/stcp/vehicles every 20s while in STCP mode
  useEffect(() => {
    if (mode !== "stcp") return;
    let cancelled = false;

    const fetchStcp = async () => {
      try {
        const res = await fetch("/api/stcp/vehicles", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as StcpVehiclesApiResponse;
        if (cancelled) return;
        if (data.source === "live_gps" && Array.isArray(data.vehicles)) {
          setStcpApiSource("live_gps");
          setStcpFetchedAtMs(Date.now());
          setLiveStcpVehicles(data.vehicles);
        } else {
          setStcpApiSource("schedule_sim");
          setLiveStcpVehicles([]);
        }
      } catch {
        if (!cancelled) {
          setStcpApiSource("schedule_sim");
          setLiveStcpVehicles([]);
        }
      }
    };

    fetchStcp();
    const interval = setInterval(fetchStcp, 20_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [mode]);

  const triggerFlyTo = useCallback(
    (lng: number, lat: number, zoom: number) => {
      flyNonceRef.current += 1;
      setFlyToRequest({ lng, lat, zoom, nonce: flyNonceRef.current });
    },
    []
  );

  const handleTick = useCallback((simSec: number, trains: ActiveTrain[]) => {
    setSimClockSec(simSec);
    setActiveTrains(trains);
  }, []);

  const handleStcpTick = useCallback(
    (simSec: number, vehicles: StcpVehicle[], effSource: StcpDataSource) => {
      setSimClockSec(simSec);
      setActiveStcpVehicles(vehicles);
      setEffectiveStcpSource(effSource);
    },
    []
  );

  const handleChangeMode = useCallback((nextMode: TransitMode) => {
    setMode(nextMode);
    setSelectedStationId(null);
    setSelectedTrainId(null);
    setSelectedStcpVehicleId(null);
    setSelectedStcpStopId(null);
  }, []);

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

  // Clicking a group highlights/shows ALL lines in that group
  const handleSelectStcpGroup = useCallback((groupId: StcpGroupId) => {
    const group = STCP_GROUP_MAP.get(groupId);
    if (!group) return;
    setSelectedStcpVehicleId(null);
    setSelectedStcpStopId(null);
    setVisibleStcpLines((prev) => {
      const allSelected =
        prev.size === group.lineIds.length &&
        group.lineIds.every((id) => prev.has(id));
      if (allSelected) {
        return new Set(DEFAULT_ACTIVE_STCP_LINES);
      }
      return new Set(group.lineIds);
    });
  }, []);

  // Clicking an individual STCP line focuses that single line & centers gently on it
  const handleFocusStcpLine = useCallback(
    (lineId: string) => {
      setSelectedStcpVehicleId(null);
      setSelectedStcpStopId(null);
      setVisibleStcpLines((prev) => {
        if (prev.size === 1 && prev.has(lineId)) {
          return new Set(DEFAULT_ACTIVE_STCP_LINES);
        }
        return new Set([lineId]);
      });
      const line = stcpLineMap.get(lineId);
      if (line && line.stops.length > 0) {
        const mid = line.stops[Math.floor(line.stops.length / 2)];
        triggerFlyTo(mid.lng, mid.lat, 13.0);
      }
    },
    [triggerFlyTo]
  );

  const handleResetStcpLines = useCallback(() => {
    setVisibleStcpLines(new Set(DEFAULT_ACTIVE_STCP_LINES));
  }, []);

  const handleSelectStation = useCallback((stationId: string) => {
    const st = stationMap.get(stationId);
    setSelectedTrainId(null);
    setSelectedStcpVehicleId(null);
    setSelectedStcpStopId(null);
    setSelectedStationId(stationId);
    if (st) {
      setVisibleLines((prev) => {
        if (st.lines.some((l) => prev.has(l))) return prev;
        const next = new Set(prev);
        st.lines.forEach((l) => next.add(l));
        return next;
      });
    }
  }, []);

  const handlePickStation = useCallback(
    (station: Station) => {
      handleSelectStation(station.id);
      triggerFlyTo(station.lng, station.lat, 14.3);
    },
    [handleSelectStation, triggerFlyTo]
  );

  const handleSelectTrain = useCallback(
    (tripId: string) => {
      setSelectedStationId(null);
      setSelectedStcpVehicleId(null);
      setSelectedStcpStopId(null);
      setSelectedTrainId(tripId);
      const tr = activeTrains.find((t) => t.tripId === tripId);
      if (tr) triggerFlyTo(tr.lng, tr.lat, 14.2);
    },
    [activeTrains, triggerFlyTo]
  );

  const handleSelectStcpVehicle = useCallback(
    (vehicleId: string) => {
      setSelectedStationId(null);
      setSelectedTrainId(null);
      setSelectedStcpStopId(null);
      setSelectedStcpVehicleId(vehicleId);
      const v = activeStcpVehicles.find((b) => b.id === vehicleId);
      if (v) triggerFlyTo(v.lng, v.lat, 14.4);
    },
    [activeStcpVehicles, triggerFlyTo]
  );

  const handleSelectStcpStop = useCallback((stopId: string) => {
    setSelectedStationId(null);
    setSelectedTrainId(null);
    setSelectedStcpVehicleId(null);
    setSelectedStcpStopId(stopId);
  }, []);

  const handlePickStcpStop = useCallback(
    (stop: StcpStopWithLines) => {
      handleSelectStcpStop(stop.id);
      setVisibleStcpLines((prev) => {
        if (stop.lines.some((l) => prev.has(l))) return prev;
        const next = new Set(prev);
        stop.lines.forEach((l) => next.add(l));
        return next;
      });
      triggerFlyTo(stop.lng, stop.lat, 14.4);
    },
    [handleSelectStcpStop, triggerFlyTo]
  );

  const handleClearSelection = useCallback(() => {
    setSelectedStationId(null);
    setSelectedTrainId(null);
    setSelectedStcpVehicleId(null);
    setSelectedStcpStopId(null);
  }, []);

  const handleCenterPorto = useCallback(() => {
    triggerFlyTo(PORTO_CENTER.lng, PORTO_CENTER.lat, PORTO_CENTER.zoom);
  }, [triggerFlyTo]);

  const handleCenterOn = useCallback(
    (lng: number, lat: number, zoom = 14.3) => {
      triggerFlyTo(lng, lat, zoom);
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
    () => (selectedStcpStopId ? stcpStopMap.get(selectedStcpStopId) ?? null : null),
    [selectedStcpStopId]
  );
  const stcpVehiclesAtStop = useMemo(() => {
    if (!selectedStcpStop) return [];
    return activeStcpVehicles.filter((v) =>
      selectedStcpStop.lines.includes(v.lineId)
    );
  }, [selectedStcpStop, activeStcpVehicles]);

  const upcomingDepartures = useMemo(() => {
    if (!selectedStationId || simClockSec === null) return [];
    return getUpcomingDepartures(selectedStationId, simClockSec, visibleLines, 3);
  }, [selectedStationId, simClockSec, visibleLines]);

  const isSheetOpen = Boolean(
    selectedStation || selectedTrain || selectedStcpVehicle || selectedStcpStop
  );

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#eef2f6] text-slate-900 select-none">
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
        onClearSelection={handleClearSelection}
        onTick={handleTick}
        onStcpTick={handleStcpTick}
      />

      <Sidebar
        mode={mode}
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
        onClose={handleClearSelection}
        onSelectTrain={handleSelectTrain}
        onSelectStation={(id) => {
          const st = stationMap.get(id);
          if (st) handlePickStation(st);
        }}
        onSelectStcpVehicle={handleSelectStcpVehicle}
        onCenterOn={handleCenterOn}
      />

      <BottomBar
        mode={mode}
        stcpSource={effectiveStcpSource}
        simClockSec={simClockSec}
        is3D={is3D}
        onToggle3D={handleToggle3D}
        onCenterPorto={handleCenterPorto}
        isSheetOpen={isSheetOpen}
      />
    </main>
  );
}
