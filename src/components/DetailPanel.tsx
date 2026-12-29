"use client";

import { useRef } from "react";
import {
  ArrowRight,
  Clock,
  Crosshair,
  MapPin,
  TrainFront,
  X,
} from "lucide-react";
import { formatEta, lineMap } from "@/lib/metro-engine";
import type {
  ActiveTrain,
  Station,
  UpcomingDeparture,
} from "@/types/metro";

interface DetailPanelProps {
  station: Station | null;
  departures: UpcomingDeparture[];
  train: ActiveTrain | null;
  onClose: () => void;
  onSelectTrain: (tripId: string) => void;
  onSelectStation: (stationId: string) => void;
  onCenterOn: (lng: number, lat: number, zoom?: number) => void;
}

export default function DetailPanel({
  station,
  departures,
  train,
  onClose,
  onSelectTrain,
  onSelectStation,
  onCenterOn,
}: DetailPanelProps) {
  const dragStartY = useRef<number | null>(null);

  if (!station && !train) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    dragStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (dragStartY.current === null) return;
    const delta = e.changedTouches[0].clientY - dragStartY.current;
    dragStartY.current = null;
    if (delta > 65) {
      onClose();
    }
  };

  // Group station departures by lineId + direction
  const groupedDepartures = new Map<
    string,
    { lineId: UpcomingDeparture["lineId"]; headsign: string; items: UpcomingDeparture[] }
  >();
  if (station) {
    for (const dep of departures) {
      const key = `${dep.lineId}|${dep.direction}`;
      const existing = groupedDepartures.get(key);
      if (existing) {
        existing.items.push(dep);
      } else {
        groupedDepartures.set(key, {
          lineId: dep.lineId,
          headsign: dep.headsign,
          items: [dep],
        });
      }
    }
  }

  return (
    <aside
      className="fixed inset-x-0 bottom-0 z-30 flex max-h-[58dvh] flex-col rounded-t-3xl border border-white/12 bg-zinc-950/90 shadow-2xl backdrop-blur-2xl md:inset-x-auto md:top-[8.75rem] md:bottom-5 md:left-4 md:max-h-[calc(100dvh-10rem)] md:w-[360px] md:rounded-3xl"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      {/* Mobile drag handle */}
      <div
        className="flex touch-pan-y flex-col items-center pt-2.5 pb-1 md:hidden"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <span className="h-1 w-10 rounded-full bg-white/25" />
      </div>

      {/* STATION PANEL */}
      {station && (
        <>
          <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 pt-2 pb-3 md:pt-4">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                <MapPin className="h-3.5 w-3.5 text-sky-400" />
                <span>{station.municipality ?? "Metro do Porto"}</span>
              </div>
              <h2 className="mt-0.5 truncate text-lg font-bold tracking-tight text-white">
                {station.name}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {station.lines.map((lid) => {
                  const line = lineMap.get(lid);
                  return (
                    <span
                      key={lid}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                      style={{
                        backgroundColor: line?.color ?? "#52525b",
                        color: line?.textColor ?? "#FFFFFF",
                      }}
                    >
                      {lid}
                      <span className="font-medium opacity-90">
                        {line?.name.replace("Linha ", "")}
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onCenterOn(station.lng, station.lat, 14.5)}
                title="Centrar estação"
                aria-label="Centrar estação"
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <Crosshair className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar painel"
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3">
            <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-zinc-300">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-sky-400" />
                Próximos metros
              </span>
              <span className="text-[11px] font-normal text-zinc-500">
                Toque para seguir
              </span>
            </div>

            {groupedDepartures.size === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-white/4 px-4 py-5 text-center text-sm text-zinc-400">
                Sem partidas previstas nas linhas visíveis.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {[...groupedDepartures.entries()].map(([key, group]) => {
                  const line = lineMap.get(group.lineId);
                  return (
                    <div
                      key={key}
                      className="rounded-2xl border border-white/8 bg-white/4 p-3"
                    >
                      <div className="mb-2 flex items-center gap-2">
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold"
                          style={{
                            backgroundColor: line?.color ?? "#52525b",
                            color: line?.textColor ?? "#FFFFFF",
                          }}
                        >
                          {group.lineId}
                        </span>
                        <span className="truncate text-sm font-semibold text-white">
                          {group.headsign}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {group.items.map((dep) => {
                          const isAt = dep.status === "at_station";
                          const isArr = dep.status === "arriving";
                          return (
                            <button
                              key={dep.tripId}
                              type="button"
                              onClick={() => onSelectTrain(dep.tripId)}
                              className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold tabular-nums transition-all active:scale-95 ${
                                isAt
                                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40"
                                  : isArr
                                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40"
                                    : "bg-zinc-900/90 text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-800"
                              }`}
                            >
                              {isAt && (
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                              )}
                              <span>
                                {isAt ? "Na estação" : formatEta(dep.etaSec)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* TRAIN PANEL */}
      {!station && train && (() => {
        const line = lineMap.get(train.lineId);
        const pct = Math.round(Math.max(0, Math.min(1, train.segmentProgress)) * 100);
        const isStopped = train.status === "stopped";
        return (
          <>
            <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 pt-2 pb-3 md:pt-4">
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg font-extrabold shadow-lg ring-2 ring-white/20"
                  style={{
                    backgroundColor: line?.color ?? "#52525b",
                    color: line?.textColor ?? "#FFFFFF",
                  }}
                >
                  {train.lineId}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    <TrainFront className="h-3.5 w-3.5 text-sky-400" />
                    <span>{line?.name ?? `Linha ${train.lineId}`}</span>
                  </div>
                  <h2 className="truncate text-base font-bold text-white">
                    Destino: {train.headsign}
                  </h2>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onCenterOn(train.lng, train.lat, 14.2)}
                  title="Centrar composição"
                  aria-label="Centrar composição"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <Crosshair className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar painel"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3.5 px-4 py-4">
              {/* Live status badge */}
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
                    isStopped
                      ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/35"
                      : "bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/35"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isStopped
                        ? "bg-emerald-400"
                        : "animate-pulse bg-sky-400"
                    }`}
                  />
                  {isStopped ? "Na estação" : "Em andamento"}
                </span>

                <span className="font-mono text-xs font-semibold tabular-nums text-zinc-200">
                  {isStopped
                    ? `Parte em ${formatEta(train.etaNextSec)}`
                    : `Próxima em ${formatEta(train.etaNextSec)}`}
                </span>
              </div>

              {/* Segment Progress */}
              <div className="rounded-2xl border border-white/8 bg-white/4 p-3.5">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-zinc-200">
                  <button
                    type="button"
                    onClick={() => onSelectStation(train.fromStationId)}
                    className="truncate text-left hover:text-sky-400 hover:underline"
                  >
                    {train.fromStationName}
                  </button>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <button
                    type="button"
                    onClick={() => onSelectStation(train.toStationId)}
                    className="truncate text-right hover:text-sky-400 hover:underline"
                  >
                    {train.toStationName}
                  </button>
                </div>

                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full transition-all duration-300 ease-linear"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: line?.color ?? "#38bdf8",
                    }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Progresso do troço</span>
                  <span className="font-mono tabular-nums">{pct}%</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectStation(train.toStationId)}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/6 text-xs font-semibold text-zinc-100 transition-colors hover:bg-white/12 active:scale-[0.99]"
              >
                <MapPin className="h-3.5 w-3.5 text-sky-400" />
                Ver estação: {train.toStationName}
              </button>
            </div>
          </>
        );
      })()}
    </aside>
  );
}
