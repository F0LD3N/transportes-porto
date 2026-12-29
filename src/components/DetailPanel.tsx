"use client";

import { useRef } from "react";
import {
  ArrowRight,
  Bus,
  Clock,
  Crosshair,
  MapPin,
  TrainFront,
  X,
} from "lucide-react";
import { formatDistance, formatEta, lineMap } from "@/lib/metro-engine";
import { stcpLineMap } from "@/lib/stcp-engine";
import type { ActiveTrain, Station, UpcomingDeparture } from "@/types/metro";
import type { StcpStopWithLines, StcpVehicle } from "@/types/stcp";

interface DetailPanelProps {
  station: Station | null;
  departures: UpcomingDeparture[];
  train: ActiveTrain | null;
  stcpVehicle: StcpVehicle | null;
  stcpStop: StcpStopWithLines | null;
  stcpVehiclesAtStop: StcpVehicle[];
  onClose: () => void;
  onSelectTrain: (tripId: string) => void;
  onSelectStation: (stationId: string) => void;
  onSelectStcpVehicle: (vehicleId: string) => void;
  onCenterOn: (lng: number, lat: number, zoom?: number) => void;
}

export default function DetailPanel({
  station,
  departures,
  train,
  stcpVehicle,
  stcpStop,
  stcpVehiclesAtStop,
  onClose,
  onSelectTrain,
  onSelectStation,
  onSelectStcpVehicle,
  onCenterOn,
}: DetailPanelProps) {
  const dragStartY = useRef<number | null>(null);

  if (!station && !train && !stcpVehicle && !stcpStop) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    dragStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (dragStartY.current === null) return;
    const delta = e.changedTouches[0].clientY - dragStartY.current;
    dragStartY.current = null;
    if (delta > 65) onClose();
  };

  const groupedDepartures = new Map<
    string,
    {
      lineId: UpcomingDeparture["lineId"];
      headsign: string;
      items: UpcomingDeparture[];
    }
  >();
  if (station) {
    for (const dep of departures) {
      const key = `${dep.lineId}|${dep.direction}`;
      const existing = groupedDepartures.get(key);
      if (existing) existing.items.push(dep);
      else
        groupedDepartures.set(key, {
          lineId: dep.lineId,
          headsign: dep.headsign,
          items: [dep],
        });
    }
  }

  return (
    <aside
      className="fixed inset-x-0 bottom-0 z-30 flex max-h-[58dvh] flex-col rounded-t-3xl border border-black/8 bg-white/92 text-slate-900 shadow-2xl shadow-slate-900/15 backdrop-blur-xl md:inset-x-auto md:top-4 md:right-4 md:bottom-auto md:max-h-[calc(100dvh-6.25rem)] md:w-[340px] md:rounded-2xl"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      {/* Mobile drag handle */}
      <div
        className="flex touch-pan-y flex-col items-center pt-2.5 pb-1 md:hidden"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <span className="h-1 w-10 rounded-full bg-slate-300" />
      </div>

      {/* METRO STATION */}
      {station && (
        <>
          <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 pt-2 pb-3 md:pt-4">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <MapPin className="h-3.5 w-3.5 text-sky-600" />
                <span>{station.municipality ?? "Metro do Porto"}</span>
              </div>
              <h2 className="mt-0.5 truncate text-lg font-bold tracking-tight text-slate-900">
                {station.name}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {station.lines.map((lid) => {
                  const line = lineMap.get(lid);
                  return (
                    <span
                      key={lid}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-xs"
                      style={{
                        backgroundColor: line?.color ?? "#64748b",
                        color: line?.textColor ?? "#FFFFFF",
                      }}
                    >
                      {lid}
                      <span className="font-medium opacity-95">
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
                aria-label="Centrar estação"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <Crosshair className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar painel"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3">
            <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-sky-600" />
                Próximos metros
              </span>
              <span className="text-[11px] font-normal text-slate-400">
                Toque para seguir
              </span>
            </div>

            {groupedDepartures.size === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm text-slate-500">
                Sem partidas previstas nas linhas visíveis.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {[...groupedDepartures.entries()].map(([key, group]) => {
                  const line = lineMap.get(group.lineId);
                  return (
                    <div
                      key={key}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-3"
                    >
                      <div className="mb-2 flex items-center gap-2">
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold shadow-xs"
                          style={{
                            backgroundColor: line?.color ?? "#64748b",
                            color: line?.textColor ?? "#FFFFFF",
                          }}
                        >
                          {group.lineId}
                        </span>
                        <span className="truncate text-sm font-semibold text-slate-900">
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
                              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold tabular-nums transition-all active:scale-95 ${
                                isAt
                                  ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300"
                                  : isArr
                                    ? "bg-amber-100 text-amber-800 ring-1 ring-amber-300"
                                    : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                              }`}
                            >
                              {isAt && (
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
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

      {/* METRO TRAIN */}
      {!station &&
        train &&
        (() => {
          const line = lineMap.get(train.lineId);
          const pct = Math.round(
            Math.max(0, Math.min(1, train.segmentProgress)) * 100
          );
          const isStopped = train.status === "stopped";
          return (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 pt-2 pb-3 md:pt-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg font-extrabold shadow-md ring-2 ring-white"
                    style={{
                      backgroundColor: line?.color ?? "#64748b",
                      color: line?.textColor ?? "#FFFFFF",
                    }}
                  >
                    {train.lineId}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <TrainFront className="h-3.5 w-3.5 text-sky-600" />
                      <span>{line?.name ?? `Linha ${train.lineId}`}</span>
                    </div>
                    <h2 className="truncate text-base font-bold text-slate-900">
                      Destino: {train.headsign}
                    </h2>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onCenterOn(train.lng, train.lat, 14.8)}
                    aria-label="Centrar composição"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <Crosshair className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Fechar painel"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-3 px-4 py-4">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
                      isStopped
                        ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200"
                        : "bg-sky-100 text-sky-800 ring-1 ring-sky-200"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isStopped ? "bg-emerald-500" : "animate-pulse bg-sky-500"
                      }`}
                    />
                    {isStopped ? "Na estação" : "Em andamento"}
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-700">
                    {isStopped
                      ? `Parte em ${formatEta(train.etaNextSec)}`
                      : `${formatDistance(train.distanceToNextM)} · ${formatEta(train.etaNextSec)}`}
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800">
                    <button
                      type="button"
                      onClick={() => onSelectStation(train.fromStationId)}
                      className="truncate text-left hover:text-sky-600 hover:underline"
                    >
                      {train.fromStationName}
                    </button>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <button
                      type="button"
                      onClick={() => onSelectStation(train.toStationId)}
                      className="truncate text-right hover:text-sky-600 hover:underline"
                    >
                      {train.toStationName}
                    </button>
                  </div>
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full transition-all duration-300 ease-linear"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: line?.color ?? "#0284c7",
                      }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Progresso do troço</span>
                    <span className="font-mono tabular-nums">{pct}%</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectStation(train.toStationId)}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50"
                >
                  <MapPin className="h-3.5 w-3.5 text-sky-600" />
                  Ver estação: {train.toStationName}
                </button>
              </div>
            </>
          );
        })()}

      {/* STCP BUS */}
      {!station &&
        !train &&
        stcpVehicle &&
        (() => {
          const line = stcpLineMap.get(stcpVehicle.lineId);
          const isStopped = stcpVehicle.status === "stopped";
          const pct = Math.round(
            Math.max(0, Math.min(1, stcpVehicle.segmentProgress)) * 100
          );
          return (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 pt-2 pb-3 md:pt-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="flex h-11 shrink-0 items-center justify-center rounded-2xl px-3 text-base font-extrabold shadow-md ring-2 ring-white"
                    style={{
                      backgroundColor: line?.color ?? "#0072CE",
                      color: line?.textColor ?? "#FFFFFF",
                    }}
                  >
                    {stcpVehicle.lineId}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <Bus className="h-3.5 w-3.5 text-sky-600" />
                      <span>
                        STCP ·{" "}
                        {stcpVehicle.source === "live_gps"
                          ? "Ao vivo (GPS)"
                          : "Simulação"}
                      </span>
                    </div>
                    <h2 className="truncate text-base font-bold text-slate-900">
                      Destino: {stcpVehicle.headsign}
                    </h2>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onCenterOn(stcpVehicle.lng, stcpVehicle.lat, 14.8)
                    }
                    aria-label="Centrar autocarro"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <Crosshair className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Fechar painel"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-3 px-4 py-4">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
                      isStopped
                        ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200"
                        : "bg-sky-100 text-sky-800 ring-1 ring-sky-200"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isStopped ? "bg-emerald-500" : "animate-pulse bg-sky-500"
                      }`}
                    />
                    {isStopped ? "Na paragem" : "Em circulação"}
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-700">
                    {isStopped
                      ? `Parte em ${formatEta(stcpVehicle.etaNextSec)}`
                      : `${formatDistance(stcpVehicle.distanceToNextM)} · ${formatEta(stcpVehicle.etaNextSec)}`}
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800">
                    <span className="truncate">{stcpVehicle.fromStopName}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate text-right">
                      {stcpVehicle.toStopName}
                    </span>
                  </div>
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full transition-all duration-300 ease-linear"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: line?.color ?? "#0284c7",
                      }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Viatura #{stcpVehicle.fleetId}</span>
                    <span className="font-mono tabular-nums">{pct}%</span>
                  </div>
                </div>
              </div>
            </>
          );
        })()}

      {/* STCP STOP */}
      {!station && !train && !stcpVehicle && stcpStop && (
        <>
          <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 pt-2 pb-3 md:pt-4">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <Bus className="h-3.5 w-3.5 text-sky-600" />
                <span>Paragem STCP</span>
              </div>
              <h2 className="mt-0.5 truncate text-lg font-bold tracking-tight text-slate-900">
                {stcpStop.name}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {stcpStop.lines.map((lid) => {
                  const line = stcpLineMap.get(lid);
                  return (
                    <span
                      key={lid}
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-xs"
                      style={{
                        backgroundColor: line?.color ?? "#0072CE",
                        color: line?.textColor ?? "#FFFFFF",
                      }}
                    >
                      {lid}
                    </span>
                  );
                })}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onCenterOn(stcpStop.lng, stcpStop.lat, 14.6)}
                aria-label="Centrar paragem"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <Crosshair className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar painel"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3">
            <div className="mb-2.5 text-xs font-semibold text-slate-700">
              Autocarros ativos nesta linha
            </div>
            {stcpVehiclesAtStop.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm text-slate-500">
                Sem viaturas ativas nas linhas visíveis.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {stcpVehiclesAtStop.slice(0, 6).map((v) => {
                  const line = stcpLineMap.get(v.lineId);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onSelectStcpVehicle(v.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2.5 text-left hover:bg-white"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold"
                          style={{
                            backgroundColor: line?.color ?? "#0072CE",
                            color: line?.textColor ?? "#FFFFFF",
                          }}
                        >
                          {v.lineId}
                        </span>
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {v.headsign}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-slate-600">
                        {v.status === "stopped"
                          ? "Na paragem"
                          : formatDistance(v.distanceToNextM)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
