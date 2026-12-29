"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2, TrainFront } from "lucide-react";
import {
  getLocalDaySeconds,
  getUpcomingDepartures,
  PORTO_CENTER,
  stationMap,
} from "@/lib/metro-engine";
import TopBar from "@/components/TopBar";
import MapControls from "@/components/MapControls";
import DetailPanel from "@/components/DetailPanel";
import {
  ALL_LINE_IDS,
  type ActiveTrain,
  type FlyToRequest,
  type LineId,
  type SpeedMultiplier,
  type Station,
} from "@/types/metro";

const MetroMap = dynamic(() => import("@/components/MetroMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-zinc-950 text-zinc-300">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400 ring-1 ring-sky-400/30">
        <TrainFront className="h-6 w-6" />
      </div>
      <div className="flex items-center gap-2 text-sm font-medium">
        <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
        <span>A carregar o mapa do Metro do Porto…</span>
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
  const [speedMultiplier, setSpeedMultiplier] = useState<SpeedMultiplier>(1);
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
          // Clicking the only active line restores all lines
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

  const handleSelectStation = useCallback(
    (stationId: string) => {
      const st = stationMap.get(stationId);
      setSelectedTrainId(null);
      setSelectedStationId(stationId);
      if (st) {
        // Ensure at least one line of this station is visible
        setVisibleLines((prev) => {
          if (st.lines.some((l) => prev.has(l))) return prev;
          const next = new Set(prev);
          st.lines.forEach((l) => next.add(l));
          return next;
        });
      }
    },
    []
  );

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
        triggerFlyTo(tr.lng, tr.lat, 13.8);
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
    (lng: number, lat: number, zoom = 14.2) => {
      triggerFlyTo(lng, lat, zoom);
    },
    [triggerFlyTo]
  );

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
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-zinc-950 text-zinc-100 select-none">
      <MetroMap
        visibleLines={visibleLines}
        selectedStationId={selectedStationId}
        selectedTrainId={selectedTrainId}
        speedMultiplier={speedMultiplier}
        flyToRequest={flyToRequest}
        onSelectStation={handleSelectStation}
        onSelectTrain={handleSelectTrain}
        onClearSelection={handleClearSelection}
        onTick={handleTick}
      />

      <TopBar
        simClockSec={simClockSec}
        activeTrainCount={activeTrains.length}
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

      <MapControls
        speedMultiplier={speedMultiplier}
        onChangeSpeed={setSpeedMultiplier}
        onCenterPorto={handleCenterPorto}
        isSheetOpen={isSheetOpen}
      />
    </main>
  );
}
