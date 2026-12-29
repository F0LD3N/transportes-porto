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

const MetroMap = dynamic(() => import("@/components/MetroMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#eef2f6] text-slate-600">
      <Image
        src="/metroportologo.svg"
        alt="Metro do Porto"
        width={48}
        height={48}
        unoptimized
        className="h-12 w-12 rounded-xl shadow-sm"
      />
      <div className="flex items-center gap-2 text-sm font-medium">
        <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
        <span>A carregar mapa 3D do Metro do Porto…</span>
      </div>
    </div>
  ),
});

export default function MetroApp() {
  const [visibleLines, setVisibleLines] = useState<Set<LineId>>(
    () => new Set(ALL_LINE_IDS)
  );
  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    null
  );
  const [selectedTrainId, setSelectedTrainId] = useState<string | null>(null);
  const [is3D, setIs3D] = useState<boolean>(true);
  const [simClockSec, setSimClockSec] = useState<number | null>(null);
  const [activeTrains, setActiveTrains] = useState<ActiveTrain[]>([]);
  const [flyToRequest, setFlyToRequest] = useState<FlyToRequest | null>(null);
  const flyNonceRef = useRef(0);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setSimClockSec(getLocalDaySeconds());
    });
    return () => cancelAnimationFrame(id);
  }, []);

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

  const handleToggleLine = useCallback((lineId: LineId) => {
    setVisibleLines((prev) => {
      const next = new Set(prev);
      if (next.has(lineId)) {
        if (next.size === 1) {
          return new Set(ALL_LINE_IDS);
        }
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

  const handleSelectStation = useCallback((stationId: string) => {
    const st = stationMap.get(stationId);
    setSelectedTrainId(null);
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
      setSelectedTrainId(tripId);
      const tr = activeTrains.find((t) => t.tripId === tripId);
      if (tr) {
        triggerFlyTo(tr.lng, tr.lat, 14.1);
      }
    },
    [activeTrains, triggerFlyTo]
  );

  const handleClearSelection = useCallback(() => {
    setSelectedStationId(null);
    setSelectedTrainId(null);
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
    for (const tr of activeTrains) {
      counts[tr.lineId] += 1;
    }
    return counts;
  }, [activeTrains]);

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

  const upcomingDepartures = useMemo(() => {
    if (!selectedStationId || simClockSec === null) return [];
    return getUpcomingDepartures(selectedStationId, simClockSec, visibleLines, 3);
  }, [selectedStationId, simClockSec, visibleLines]);

  const isSheetOpen = Boolean(selectedStation || selectedTrain);

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#eef2f6] text-slate-900 select-none">
      <MetroMap
        visibleLines={visibleLines}
        selectedStationId={selectedStationId}
        selectedTrainId={selectedTrainId}
        is3D={is3D}
        flyToRequest={flyToRequest}
        onSelectStation={handleSelectStation}
        onSelectTrain={handleSelectTrain}
        onClearSelection={handleClearSelection}
        onTick={handleTick}
      />

      <Sidebar
        activeTrainCount={activeTrains.length}
        lineCounts={lineCounts}
        visibleLines={visibleLines}
        onToggleLine={handleToggleLine}
        onResetLines={handleResetLines}
        onPickStation={handlePickStation}
      />

      <DetailPanel
        station={selectedStation}
        departures={upcomingDepartures}
        train={selectedTrain}
        onClose={handleClearSelection}
        onSelectTrain={handleSelectTrain}
        onSelectStation={(id) => {
          const st = stationMap.get(id);
          if (st) handlePickStation(st);
        }}
        onCenterOn={handleCenterOn}
      />

      <BottomBar
        simClockSec={simClockSec}
        is3D={is3D}
        onToggle3D={handleToggle3D}
        onCenterPorto={handleCenterPorto}
        isSheetOpen={isSheetOpen}
      />
    </main>
  );
}
