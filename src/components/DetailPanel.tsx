"use client";

import { useRef } from "react";
import {
  ArrowRightLeft,
  Bus,
  Check,
  Clock,
  Crosshair,
  Link2,
  MapPin,
  Star,
  X,
} from "lucide-react";
import { useCopyLink } from "@/hooks/useCopyLink";
import type { BusNetwork } from "@/lib/bus-engine";
import {
  findNearbyMetroStations,
  formatDistance,
  formatEta,
  lineMap,
} from "@/lib/metro-engine";
import type {
  BusLine,
  BusOperator,
  BusStopWithLines,
  BusVehicle,
} from "@/types/bus";
import type {
  ActiveTrain,
  LineId,
  MetroLine,
  Station,
  UpcomingDeparture,
} from "@/types/metro";
import type { StcpGroupId } from "@/types/stcp";
import type { UnirGroupId } from "@/types/unir";

interface DetailPanelProps {
  station: Station | null;
  departures: UpcomingDeparture[];
  train: ActiveTrain | null;
  activeTrains: ActiveTrain[];
  focusedMetroLine: MetroLine | null;
  stcpNetwork: BusNetwork<StcpGroupId> | null;
  unirNetwork: BusNetwork<UnirGroupId> | null;
  stcpVehicle: BusVehicle | null;
  activeStcpVehicles: BusVehicle[];
  stcpStop: BusStopWithLines | null;
  stcpVehiclesAtStop: BusVehicle[];
  stcpLine: BusLine<StcpGroupId> | null;
  stcpVehiclesOnLine: BusVehicle[];
  unirVehicle: BusVehicle | null;
  activeUnirVehicles: BusVehicle[];
  unirStop: BusStopWithLines | null;
  unirVehiclesAtStop: BusVehicle[];
  unirLine: BusLine<UnirGroupId> | null;
  unirVehiclesOnLine: BusVehicle[];
  isFollowing: boolean;
  onToggleFollow: () => void;
  onShowFullLine: () => void;
  onBackFromVehicle: () => void;
  onClearFocusedLine: () => void;
  onFitFocusedLine: () => void;
  onFocusMetroLine: (lineId: LineId) => void;
  onFocusStcpLine: (lineId: string) => void;
  onFocusUnirLine: (lineId: string) => void;
  favoriteIds: Set<string>;
  onToggleFavorite: (id: string, name: string, code?: string) => void;
  onClose: () => void;
  onSelectTrain: (tripId: string) => void;
  onSelectStation: (stationId: string) => void;
  onSelectStcpVehicle: (vehicleId: string) => void;
  onPickStcpStopById: (stopId: string) => void;
  onSelectUnirVehicle: (vehicleId: string) => void;
  onPickUnirStopById: (stopId: string) => void;
  onCenterOn: (lng: number, lat: number, zoom?: number) => void;
}

import LineThermometer from "@/components/LineThermometer";
import VehicleDetailView from "@/components/VehicleDetailView";

export default function DetailPanel({
  station,
  departures,
  train,
  activeTrains,
  focusedMetroLine,
  stcpNetwork,
  unirNetwork,
  stcpVehicle,
  activeStcpVehicles,
  stcpStop,
  stcpVehiclesAtStop,
  stcpLine,
  stcpVehiclesOnLine,
  unirVehicle,
  activeUnirVehicles,
  unirStop,
  unirVehiclesAtStop,
  unirLine,
  unirVehiclesOnLine,
  isFollowing,
  onToggleFollow,
  onShowFullLine,
  onBackFromVehicle,
  onClearFocusedLine,
  onFitFocusedLine,
  onFocusMetroLine,
  onFocusStcpLine,
  onFocusUnirLine,
  favoriteIds,
  onToggleFavorite,
  onClose,
  onSelectTrain,
  onSelectStation,
  onSelectStcpVehicle,
  onPickStcpStopById,
  onSelectUnirVehicle,
  onPickUnirStopById,
  onCenterOn,
}: DetailPanelProps) {
  const dragStartY = useRef<number | null>(null);
  const { copiedQuery, copyLink } = useCopyLink();

  const activeBusVehicle = stcpVehicle ?? unirVehicle;
  const activeBusStop = stcpStop ?? unirStop;
  const activeBusLine = stcpLine ?? unirLine;
  const busOperator: BusOperator = unirStop || unirVehicle || unirLine ? "unir" : "stcp";

  if (
    !station &&
    !train &&
    !focusedMetroLine &&
    !activeBusVehicle &&
    !activeBusStop &&
    !activeBusLine
  ) {
    return null;
  }

  const isStationOrStop = Boolean(station || activeBusStop);

  const renderCopyButton = (query: string) => {
    const isCopied = copiedQuery === query;
    return (
      <button
        type="button"
        onClick={() => copyLink(query)}
        aria-label={isCopied ? "Link copiado" : "Copiar link"}
        title={isCopied ? "Link copiado!" : "Copiar link"}
        className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
          isCopied
            ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400"
            : "text-slate-500 hover:bg-slate-100 hover:text-sky-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-sky-400"
        }`}
      >
        {isCopied ? (
          <Check className="h-4 w-4" />
        ) : (
          <Link2 className="h-4 w-4" />
        )}
      </button>
    );
  };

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

  // Intermodal connections for Metro station -> nearby STCP/UNIR stops
  const nearbyBusLinks = station
    ? [
        ...(stcpNetwork
          ?.findNearbyStops(station.lng, station.lat, 180, 4)
          .map((item) => ({ ...item, operator: "stcp" as const })) ?? []),
        ...(unirNetwork
          ?.findNearbyStops(station.lng, station.lat, 180, 2)
          .map((item) => ({ ...item, operator: "unir" as const })) ?? []),
      ]
        .sort((a, b) => a.distanceM - b.distanceM)
        .slice(0, 4)
    : [];

  // Intermodal connections for STCP/UNIR stop -> nearby Metro stations
  const nearbyMetroLinks = activeBusStop
    ? findNearbyMetroStations(activeBusStop.lng, activeBusStop.lat, 250, 3)
    : [];

  return (
    <aside
      className={`fixed inset-x-0 bottom-0 z-30 flex max-h-[58dvh] flex-col rounded-t-3xl border border-black/8 bg-white/94 text-slate-900 shadow-2xl shadow-slate-900/15 backdrop-blur-xl md:inset-x-auto md:top-4 md:right-4 md:bottom-auto md:max-h-[calc(100dvh-6.25rem)] md:w-[348px] md:rounded-2xl dark:border-white/10 dark:bg-slate-900/94 dark:text-slate-100 dark:shadow-black/50 ${
        isStationOrStop ? "" : "md:hidden"
      }`}
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      {/* Mobile drag handle */}
      <div
        className="flex touch-pan-y flex-col items-center pt-2.5 pb-1 md:hidden"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-600" />
      </div>

      {/* METRO STATION */}
      {station && (
        <>
          <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 pt-2 pb-3 md:pt-4 dark:border-slate-700/80">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <MapPin className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>{station.municipality ?? "Metro do Porto"}</span>
              </div>
              <h2 className="mt-0.5 truncate text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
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
              {renderCopyButton(
                `?mode=metro&station=${encodeURIComponent(station.id)}`
              )}
              <button
                type="button"
                onClick={() => onToggleFavorite(station.id, station.name)}
                aria-label={
                  favoriteIds.has(station.id)
                    ? "Remover dos favoritos"
                    : "Guardar nos favoritos"
                }
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-amber-500 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <Star
                  className={`h-4 w-4 ${
                    favoriteIds.has(station.id)
                      ? "fill-amber-400 text-amber-500"
                      : ""
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={() => onCenterOn(station.lng, station.lat, 14.5)}
                aria-label="Centrar estação"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <Crosshair className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar painel"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3">
            <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                Próximos metros
              </span>
              <span className="text-[11px] font-normal text-slate-400">
                Toque para seguir
              </span>
            </div>

            {groupedDepartures.size === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                Sem partidas previstas nas linhas visíveis.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {[...groupedDepartures.entries()].map(([key, group]) => {
                  const line = lineMap.get(group.lineId);
                  return (
                    <div
                      key={key}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-3 dark:border-slate-700/80 dark:bg-slate-800/70"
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
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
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
                                  ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-700"
                                  : isArr
                                    ? "bg-amber-100 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-700"
                                    : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-800"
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

            {/* Intermodal connections: STCP / UNIR stops < 180m */}
            {nearbyBusLinks.length > 0 && (
              <div className="mt-4 border-t border-slate-200/80 pt-3 dark:border-slate-700/80">
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <ArrowRightLeft className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                  <span>Ligações próximas</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {nearbyBusLinks.map(({ stop, distanceM, operator }) => {
                    const net = operator === "unir" ? unirNetwork : stcpNetwork;
                    const fallback = operator === "unir" ? "#009B77" : "#0072CE";
                    return (
                      <button
                        key={`${operator}-${stop.id}`}
                        type="button"
                        onClick={() =>
                          operator === "unir"
                            ? onPickUnirStopById(stop.id)
                            : onPickStcpStopById(stop.id)
                        }
                        className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-white/80 px-3 py-2 text-left transition-colors hover:bg-slate-50 dark:border-slate-700/70 dark:bg-slate-800/60 dark:hover:bg-slate-800"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-extrabold uppercase text-white ${
                                operator === "unir"
                                  ? "bg-[#009B77]"
                                  : "bg-[#0072CE]"
                              }`}
                            >
                              {operator}
                            </span>
                            <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {stop.name}
                            </span>
                            <span className="shrink-0 font-mono text-[9.5px] text-slate-400">
                              {stop.code}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {stop.lines.slice(0, 5).map((lid) => {
                              const line = net?.lineMap.get(lid);
                              return (
                                <span
                                  key={lid}
                                  className="rounded-full px-1.5 py-0.2 text-[9px] font-bold"
                                  style={{
                                    backgroundColor: line?.color ?? fallback,
                                    color: line?.textColor ?? "#FFFFFF",
                                  }}
                                >
                                  {lid}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[10.5px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                          {formatDistance(distanceM)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* MOBILE: Vehicle detail view (Metro, STCP or UNIR) */}
      {!station && !activeBusStop && (train || activeBusVehicle) && (
        <div className="flex min-h-0 flex-1 flex-col md:hidden">
          <VehicleDetailView
            train={train}
            busVehicle={activeBusVehicle}
            busLineMap={
              busOperator === "unir"
                ? unirNetwork?.lineMap
                : stcpNetwork?.lineMap
            }
            getBusUpcomingStops={
              busOperator === "unir"
                ? unirNetwork?.getVehicleUpcomingStops
                : stcpNetwork?.getVehicleUpcomingStops
            }
            isFollowing={isFollowing}
            onToggleFollow={onToggleFollow}
            onShowFullLine={onShowFullLine}
            onBack={onBackFromVehicle}
            onSelectMetroStation={onSelectStation}
            onSelectBusStop={
              busOperator === "unir" ? onPickUnirStopById : onPickStcpStopById
            }
          />
        </div>
      )}

      {/* MOBILE: Vertical Line Thermometer (Metro, STCP or UNIR) */}
      {!station &&
        !activeBusStop &&
        !train &&
        !activeBusVehicle &&
        focusedMetroLine && (
          <div className="flex min-h-0 flex-1 flex-col md:hidden">
            <LineThermometer
              metroLine={focusedMetroLine}
              metroTrains={activeTrains}
              onBack={onClearFocusedLine}
              onFitLine={onFitFocusedLine}
              onSelectMetroStation={onSelectStation}
              onSelectMetroTrain={onSelectTrain}
              onSwitchMetroLine={onFocusMetroLine}
            />
          </div>
        )}

      {!station &&
        !activeBusStop &&
        !train &&
        !activeBusVehicle &&
        !focusedMetroLine &&
        stcpLine && (
          <div className="flex min-h-0 flex-1 flex-col md:hidden">
            <LineThermometer
              busOperator="stcp"
              busLine={stcpLine}
              busVehicles={
                stcpVehiclesOnLine.length > 0
                  ? stcpVehiclesOnLine
                  : activeStcpVehicles
              }
              busStopMap={stcpNetwork?.stopMap}
              busLineMap={stcpNetwork?.lineMap}
              onBack={onClearFocusedLine}
              onFitLine={onFitFocusedLine}
              onSelectBusStop={onPickStcpStopById}
              onSelectBusVehicle={onSelectStcpVehicle}
              onSwitchBusLine={onFocusStcpLine}
            />
          </div>
        )}

      {!station &&
        !activeBusStop &&
        !train &&
        !activeBusVehicle &&
        !focusedMetroLine &&
        !stcpLine &&
        unirLine && (
          <div className="flex min-h-0 flex-1 flex-col md:hidden">
            <LineThermometer
              busOperator="unir"
              busLine={unirLine}
              busVehicles={
                unirVehiclesOnLine.length > 0
                  ? unirVehiclesOnLine
                  : activeUnirVehicles
              }
              busStopMap={unirNetwork?.stopMap}
              busLineMap={unirNetwork?.lineMap}
              onBack={onClearFocusedLine}
              onFitLine={onFitFocusedLine}
              onSelectBusStop={onPickUnirStopById}
              onSelectBusVehicle={onSelectUnirVehicle}
              onSwitchBusLine={onFocusUnirLine}
            />
          </div>
        )}

      {/* STCP or UNIR STOP */}
      {!station && !train && !activeBusVehicle && activeBusStop && (() => {
        const isUnir = Boolean(unirStop);
        const op: BusOperator = isUnir ? "unir" : "stcp";
        const net = isUnir ? unirNetwork : stcpNetwork;
        const vehicles = isUnir ? unirVehiclesAtStop : stcpVehiclesAtStop;
        const fallbackColor = isUnir ? "#009B77" : "#0072CE";
        const arrivals = net ? net.computeStopArrivals(activeBusStop, vehicles) : [];
        const isFav = favoriteIds.has(activeBusStop.id);

        return (
          <>
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 pt-2 pb-3 md:pt-4 dark:border-slate-700/80">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Bus
                    className={`h-3.5 w-3.5 ${
                      isUnir
                        ? "text-[#009B77] dark:text-emerald-400"
                        : "text-sky-600 dark:text-sky-400"
                    }`}
                  />
                  <span>Paragem {isUnir ? "UNIR" : "STCP"}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                    {activeBusStop.code}
                  </span>
                </div>
                <h2 className="mt-0.5 truncate text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  {activeBusStop.name}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {activeBusStop.lines.map((lid) => {
                    const line = net?.lineMap.get(lid);
                    return (
                      <button
                        key={lid}
                        type="button"
                        onClick={() =>
                          isUnir ? onFocusUnirLine(lid) : onFocusStcpLine(lid)
                        }
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-xs transition-transform hover:scale-105"
                        style={{
                          backgroundColor: line?.color ?? fallbackColor,
                          color: line?.textColor ?? "#FFFFFF",
                        }}
                      >
                        {lid}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {renderCopyButton(
                  `?mode=${op}&stop=${encodeURIComponent(activeBusStop.code)}`
                )}
                <button
                  type="button"
                  onClick={() =>
                    onToggleFavorite(
                      activeBusStop.id,
                      activeBusStop.name,
                      activeBusStop.code
                    )
                  }
                  aria-label={
                    isFav ? "Remover dos favoritos" : "Guardar nos favoritos"
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-amber-500 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  <Star
                    className={`h-4 w-4 ${
                      isFav ? "fill-amber-400 text-amber-500" : ""
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onCenterOn(activeBusStop.lng, activeBusStop.lat, 14.6)
                  }
                  aria-label="Centrar paragem"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <Crosshair className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar painel"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3">
              <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span className="flex items-center gap-1.5">
                  <Clock
                    className={`h-3.5 w-3.5 ${
                      isUnir
                        ? "text-[#009B77] dark:text-emerald-400"
                        : "text-sky-600 dark:text-sky-400"
                    }`}
                  />
                  Próximos autocarros
                </span>
                <span className="text-[11px] font-normal text-slate-400">
                  No sentido da paragem
                </span>
              </div>
              {arrivals.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                  Sem viaturas a aproximar-se nas linhas selecionadas.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {arrivals.slice(0, 10).map((arr) => {
                    const v = arr.vehicle;
                    const line = net?.lineMap.get(v.lineId);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() =>
                          isUnir
                            ? onSelectUnirVehicle(v.id)
                            : onSelectStcpVehicle(v.id)
                        }
                        className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2.5 text-left transition-colors hover:bg-white dark:border-slate-700/80 dark:bg-slate-800/70 dark:hover:bg-slate-800"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold"
                              style={{
                                backgroundColor: line?.color ?? fallbackColor,
                                color: line?.textColor ?? "#FFFFFF",
                              }}
                            >
                              {v.lineId}
                            </span>
                            <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {v.headsign}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                                arr.isLive
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                                  : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                              }`}
                            >
                              {arr.isLive ? "Ao vivo" : "Horário"}
                            </span>
                            <span className="font-mono text-[10.5px] tabular-nums text-slate-500 dark:text-slate-400">
                              {arr.distanceM === 0
                                ? "0 m"
                                : formatDistance(arr.distanceM)}
                            </span>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div
                            className={`text-sm font-extrabold tabular-nums ${
                              arr.etaSec < 60
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-slate-900 dark:text-slate-100"
                            }`}
                          >
                            {arr.etaLabel}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Intermodal connections: nearby Metro stations < 250m */}
              {nearbyMetroLinks.length > 0 && (
                <div className="mt-4 border-t border-slate-200/80 pt-3 dark:border-slate-700/80">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <ArrowRightLeft className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                    <span>Metro próximo</span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {nearbyMetroLinks.map(({ station: st, distanceM }) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => onSelectStation(st.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-white/80 px-3 py-2 text-left transition-colors hover:bg-slate-50 dark:border-slate-700/70 dark:bg-slate-800/60 dark:hover:bg-slate-800"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {st.name}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {st.lines.map((lid) => {
                              const line = lineMap.get(lid);
                              return (
                                <span
                                  key={lid}
                                  className="flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-extrabold"
                                  style={{
                                    backgroundColor: line?.color ?? "#64748b",
                                    color: line?.textColor ?? "#FFFFFF",
                                  }}
                                >
                                  {lid}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[10.5px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                          {formatDistance(distanceM)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        );
      })()}
    </aside>
  );
}
