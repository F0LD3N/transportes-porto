"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Bus,
  Check,
  ChevronUp,
  Clock,
  Crosshair,
  Link2,
  MapPin,
  Route,
  Star,
  X,
} from "lucide-react";
import { useCopyLink } from "@/hooks/useCopyLink";
import { getCpPlannerStop, getMetroPlannerStop, type PlannerStop } from "@/lib/route-planner";
import type { BusNetwork } from "@/lib/bus-engine";
import { matchCpDepartureStatus } from "@/lib/cp-ip";
import type { MetroLineAlert } from "@/lib/metro-alerts";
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
import { cpLineMap } from "@/lib/cp-engine";
import type {
  ActiveCpTrain,
  CpLine,
  CpLineId,
  CpLiveDepartureStatus,
  CpStation,
  CpUpcomingDeparture,
} from "@/types/cp";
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
  metroLineAlerts?: MetroLineAlert[];
  cpStation: CpStation | null;
  cpDepartures: CpUpcomingDeparture[];
  cpTrain: ActiveCpTrain | null;
  cpLiveItems?: CpLiveDepartureStatus[];
  cpLiveStatus?: CpLiveDepartureStatus | null;
  activeCpTrains: ActiveCpTrain[];
  focusedCpLine: CpLine | null;
  simClockSec?: number | null;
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
  onFocusCpLine: (lineId: CpLineId) => void;
  onFocusStcpLine: (lineId: string) => void;
  onFocusUnirLine: (lineId: string) => void;
  stcpLastLiveMs?: number;
  unirLastLiveMs?: number;
  favoriteIds: Set<string>;
  favoriteLineIds?: Set<string>;
  onToggleFavorite: (id: string, name: string, code?: string) => void;
  onToggleLineFavorite?: (
    operator: "metro" | "cp" | BusOperator,
    id: string,
    name: string,
    color?: string,
    textColor?: string
  ) => void;
  onClose: () => void;
  onSelectTrain: (tripId: string) => void;
  onSelectStation: (stationId: string) => void;
  onSelectCpTrain: (tripId: string) => void;
  onSelectCpStation: (stationId: string) => void;
  onSelectStcpVehicle: (vehicleId: string) => void;
  onPickStcpStopById: (stopId: string) => void;
  onSelectUnirVehicle: (vehicleId: string) => void;
  onPickUnirStopById: (stopId: string) => void;
  onCenterOn: (lng: number, lat: number, zoom?: number) => void;
  onPlanRouteToStop?: (stop: PlannerStop) => void;
}

import LineThermometer from "@/components/LineThermometer";
import VehicleDetailView from "@/components/VehicleDetailView";

export default function DetailPanel({
  station,
  departures,
  train,
  activeTrains,
  focusedMetroLine,
  metroLineAlerts = [],
  cpStation,
  cpDepartures,
  cpTrain,
  cpLiveItems = [],
  cpLiveStatus = null,
  activeCpTrains,
  focusedCpLine,
  simClockSec = null,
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
  onFocusCpLine,
  onFocusStcpLine,
  onFocusUnirLine,
  stcpLastLiveMs,
  unirLastLiveMs,
  favoriteIds,
  favoriteLineIds,
  onToggleFavorite,
  onToggleLineFavorite,
  onClose,
  onSelectTrain,
  onSelectStation,
  onSelectCpTrain,
  onSelectCpStation,
  onSelectStcpVehicle,
  onPickStcpStopById,
  onSelectUnirVehicle,
  onPickUnirStopById,
  onCenterOn,
  onPlanRouteToStop,
}: DetailPanelProps) {
  const asideRef = useRef<HTMLElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
    startTime: number;
    moved: boolean;
  } | null>(null);
  const lastPointerUpAtRef = useRef(0);
  const { copiedQuery, copyLink } = useCopyLink();
  const [sheetSnap, setSheetSnap] = useState<"peek" | "medium" | "expanded">("medium");
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);

  const activeBusVehicle = stcpVehicle ?? unirVehicle;
  const activeBusStop = stcpStop ?? unirStop;
  const activeBusLine = stcpLine ?? unirLine;
  const busOperator: BusOperator = unirStop || unirVehicle || unirLine ? "unir" : "stcp";

  const entityKey =
    (station ? `metro-stop:${station.id}` : "") ||
    (cpStation ? `cp-stop:${cpStation.id}` : "") ||
    (stcpStop ? `stcp-stop:${stcpStop.id}` : "") ||
    (unirStop ? `unir-stop:${unirStop.id}` : "") ||
    (train ? `metro-train:${train.tripId}` : "") ||
    (cpTrain ? `cp-train:${cpTrain.tripId}` : "") ||
    (stcpVehicle ? `stcp-veh:${stcpVehicle.id}` : "") ||
    (unirVehicle ? `unir-veh:${unirVehicle.id}` : "") ||
    (focusedMetroLine ? `metro-line:${focusedMetroLine.id}` : "") ||
    (focusedCpLine ? `cp-line:${focusedCpLine.id}` : "") ||
    (stcpLine ? `stcp-line:${stcpLine.id}` : "") ||
    (unirLine ? `unir-line:${unirLine.id}` : "");

  useEffect(() => {
    setSheetSnap("medium");
    setDragHeightPx(null);
    dragStateRef.current = null;
  }, [entityKey]);

  if (!entityKey) {
    return null;
  }

  const isStationOrStop = Boolean(station || cpStation || activeBusStop);

  const getPeekInfo = (): {
    badge?: string;
    badgeBg?: string;
    badgeColor?: string;
    title: string;
    subtitle: string;
    isPill?: boolean;
  } => {
    if (station) {
      return {
        title: station.name,
        subtitle: station.municipality ?? "Metro do Porto",
      };
    }
    if (cpStation) {
      return {
        badge: "CP",
        badgeBg: "#006A4E",
        badgeColor: "#FFFFFF",
        title: cpStation.name,
        subtitle: "CP — Urbanos do Porto",
        isPill: true,
      };
    }
    if (activeBusStop) {
      const isUnir = Boolean(unirStop);
      return {
        badge: activeBusStop.code,
        badgeBg: isUnir ? "#009B77" : "#0072CE",
        badgeColor: "#FFFFFF",
        title: activeBusStop.name,
        subtitle: `Paragem ${isUnir ? "UNIR" : "STCP"}`,
        isPill: true,
      };
    }
    if (train) {
      const l = lineMap.get(train.lineId);
      return {
        badge: train.lineId,
        badgeBg: l?.color ?? "#0072CE",
        badgeColor: l?.textColor ?? "#FFFFFF",
        title: `para ${train.headsign}`,
        subtitle:
          train.status === "stopped"
            ? `Parado: ${train.fromStationName}`
            : `Próx.: ${train.toStationName}`,
        isPill: false,
      };
    }
    if (activeBusVehicle) {
      const isUnir = activeBusVehicle.operator === "unir";
      const net = isUnir ? unirNetwork : stcpNetwork;
      const l = net?.lineMap.get(activeBusVehicle.lineId);
      return {
        badge: activeBusVehicle.lineId,
        badgeBg: l?.color ?? (isUnir ? "#009B77" : "#0072CE"),
        badgeColor: l?.textColor ?? "#FFFFFF",
        title: `para ${activeBusVehicle.headsign}`,
        subtitle:
          activeBusVehicle.status === "stopped"
            ? `Parado: ${activeBusVehicle.fromStopName}`
            : `Próx.: ${activeBusVehicle.toStopName}`,
        isPill: true,
      };
    }
    if (focusedMetroLine) {
      return {
        badge: focusedMetroLine.shortName,
        badgeBg: focusedMetroLine.color,
        badgeColor: focusedMetroLine.textColor,
        title: focusedMetroLine.name,
        subtitle: `${focusedMetroLine.terminals[0]} – ${focusedMetroLine.terminals[1]}`,
        isPill: false,
      };
    }
    if (cpTrain) {
      const l = cpLineMap.get(cpTrain.lineId);
      return {
        badge: cpTrain.lineId,
        badgeBg: l?.color ?? "#006A4E",
        badgeColor: l?.textColor ?? "#FFFFFF",
        title: `para ${cpTrain.headsign}`,
        subtitle:
          cpTrain.status === "stopped"
            ? `Parado: ${cpTrain.fromStationName}`
            : `Próx.: ${cpTrain.toStationName}`,
        isPill: true,
      };
    }
    if (focusedCpLine) {
      return {
        badge: focusedCpLine.shortName,
        badgeBg: focusedCpLine.color,
        badgeColor: focusedCpLine.textColor,
        title: focusedCpLine.name,
        subtitle: `${focusedCpLine.terminals[0]} – ${focusedCpLine.terminals[1]}`,
        isPill: true,
      };
    }
    if (activeBusLine) {
      const isUnir = Boolean(unirLine);
      return {
        badge: activeBusLine.id,
        badgeBg: activeBusLine.color,
        badgeColor: activeBusLine.textColor,
        title: `${isUnir ? "UNIR" : "STCP"} ${activeBusLine.id}`,
        subtitle: `${activeBusLine.terminals[0]} – ${activeBusLine.terminals[1]}`,
        isPill: true,
      };
    }
    return { title: "Detalhes", subtitle: "" };
  };

  const peek = getPeekInfo();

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

  const PEEK_HEIGHT_PX = 84;
  const MEDIUM_RATIO = 0.54;
  const EXPANDED_RATIO = 0.82;
  const isDragging = dragHeightPx !== null;
  const showPeekBar = sheetSnap === "peek" && !isDragging;

  const toggleSnapFromTap = () => {
    setSheetSnap((prev) => (prev === "peek" ? "medium" : "peek"));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest("[data-no-drag]")) return;
    const aside = asideRef.current;
    if (!aside) return;
    const rect = aside.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight: rect.height,
      startTime: performance.now(),
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointerId
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const deltaY = e.clientY - state.startY;
    if (!state.moved && Math.abs(deltaY) <= 6) return;
    state.moved = true;
    const vh = window.innerHeight || 844;
    const nextHeight = Math.max(72, Math.min(vh * 0.88, state.startHeight - deltaY));
    setDragHeightPx(nextHeight);
  };

  const finishDrag = (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    lastPointerUpAtRef.current = Date.now();

    if (cancelled) {
      setDragHeightPx(null);
      return;
    }

    const deltaY = e.clientY - state.startY;
    const elapsedMs = Math.max(16, performance.now() - state.startTime);
    const velocity = deltaY / elapsedMs;

    if (!state.moved) {
      setDragHeightPx(null);
      toggleSnapFromTap();
      return;
    }

    const vh = window.innerHeight || 844;
    const mediumPx = vh * MEDIUM_RATIO;
    const expandedPx = vh * EXPANDED_RATIO;
    const currentPx = Math.max(72, Math.min(vh * 0.88, state.startHeight - deltaY));

    setDragHeightPx(null);

    if (sheetSnap === "peek" && deltaY > 70) {
      onClose();
      return;
    }

    if (velocity > 0.45) {
      if (sheetSnap === "expanded") setSheetSnap("medium");
      else if (sheetSnap === "medium") setSheetSnap("peek");
      else if (deltaY > 60) onClose();
      return;
    }
    if (velocity < -0.45) {
      if (sheetSnap === "peek") setSheetSnap("medium");
      else setSheetSnap("expanded");
      return;
    }

    const candidates: { snap: "peek" | "medium" | "expanded"; px: number }[] = [
      { snap: "peek", px: PEEK_HEIGHT_PX },
      { snap: "medium", px: mediumPx },
      { snap: "expanded", px: expandedPx },
    ];
    let best = candidates[0];
    let bestDiff = Math.abs(currentPx - best.px);
    for (const c of candidates) {
      const diff = Math.abs(currentPx - c.px);
      if (diff < bestDiff) {
        best = c;
        bestDiff = diff;
      }
    }
    setSheetSnap(best.snap);
  };

  const handleHandleClick = () => {
    if (Date.now() - lastPointerUpAtRef.current < 350) return;
    toggleSnapFromTap();
  };

  const handleHandleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleSnapFromTap();
    }
  };

  const sheetHeightValue =
    dragHeightPx !== null
      ? `${Math.round(dragHeightPx)}px`
      : sheetSnap === "peek"
        ? `${PEEK_HEIGHT_PX}px`
        : sheetSnap === "expanded"
          ? `${EXPANDED_RATIO * 100}dvh`
          : `${MEDIUM_RATIO * 100}dvh`;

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
      ref={asideRef}
      className={`fixed inset-x-0 bottom-0 z-30 flex h-[var(--sheet-h)] flex-col overflow-hidden rounded-t-3xl border border-black/8 bg-white/95 text-slate-900 shadow-2xl shadow-slate-900/15 backdrop-blur-xl ${
        isDragging ? "transition-none" : "transition-[height] duration-200 ease-out"
      } md:inset-x-auto md:top-4 md:right-4 md:bottom-auto md:h-auto md:max-h-[calc(100dvh-6.25rem)] md:w-[348px] md:rounded-2xl md:transition-none dark:border-white/10 dark:bg-slate-900/95 dark:text-slate-100 dark:shadow-black/50 ${
        isStationOrStop ? "" : "md:hidden"
      }`}
      style={
        {
          "--sheet-h": sheetHeightValue,
          paddingBottom: "max(0.65rem, env(safe-area-inset-bottom))",
        } as CSSProperties
      }
    >
      {/* Mobile drag/tap handle bar (Pointer Events for touch + mouse) */}
      <div
        role="button"
        tabIndex={0}
        onClick={handleHandleClick}
        onKeyDown={handleHandleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        aria-label={sheetSnap === "peek" ? "Expandir painel" : "Recolher painel"}
        className="flex min-h-[30px] w-full shrink-0 cursor-grab touch-none select-none flex-col items-center justify-center pt-2.5 pb-1.5 active:cursor-grabbing md:hidden"
      >
        <span className="h-1.5 w-11 rounded-full bg-slate-300 dark:bg-slate-600" />
      </div>

      {/* Mobile collapsed peek bar */}
      {showPeekBar && (
        <div
          className="flex shrink-0 cursor-grab touch-none select-none items-center justify-between gap-2 px-4 pt-0 pb-1 active:cursor-grabbing md:hidden"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
            {peek.badge && (
              <span
                className={`flex shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold shadow-xs ${
                  peek.isPill ? "h-6 px-2" : "h-6 w-6"
                }`}
                style={{
                  backgroundColor: peek.badgeBg ?? "#64748b",
                  color: peek.badgeColor ?? "#FFFFFF",
                }}
              >
                {peek.badge}
              </span>
            )}
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                {peek.title}
              </div>
              {peek.subtitle && (
                <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {peek.subtitle}
                </div>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1" data-no-drag="true">
            <button
              type="button"
              onClick={() => setSheetSnap("medium")}
              aria-label="Expandir painel"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            >
              <ChevronUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel"
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <div
        className={`${
          showPeekBar ? "hidden md:flex" : "flex"
        } min-h-0 flex-1 flex-col overflow-hidden`}
      >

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

            <div className="flex shrink-0 items-center gap-0.5">
              {onPlanRouteToStop && (
                <button
                  type="button"
                  onClick={() => {
                    const st = getMetroPlannerStop(station.id);
                    if (st) onPlanRouteToStop(st);
                  }}
                  title="Como ir para aqui"
                  aria-label="Como ir para aqui"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 dark:text-slate-400 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-400"
                >
                  <Route className="h-4 w-4" />
                </button>
              )}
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

          <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
            {(() => {
              const stAlerts = metroLineAlerts.filter((a) =>
                a.lines.some((lid) => station.lines.includes(lid))
              );
              if (stAlerts.length === 0) return null;
              const top = stAlerts[0];
              const isCritical = top.severity === "critical";
              return (
                <div
                  className={`mb-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] leading-snug ${
                    isCritical
                      ? "border-red-200 bg-red-50 text-red-900 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-200"
                      : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
                  }`}
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold">
                      {top.title}{" "}
                      <span className="opacity-75">
                        ({top.lines.join(", ")})
                      </span>
                    </div>
                    <p className="mt-0.5 opacity-90">{top.message}</p>
                  </div>
                </div>
              );
            })()}
            <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                Próximos metros
              </span>
              <span className="text-[11px] font-normal text-slate-400">
                Até 59 min
              </span>
            </div>

            {groupedDepartures.size === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                Sem partidas previstas nos próximos 59 min.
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

      {/* CP STATION */}
      {!station && cpStation && (() => {
        const cpGrouped = new Map<
          string,
          { lineId: CpLineId; headsign: string; items: CpUpcomingDeparture[] }
        >();
        for (const dep of cpDepartures) {
          const key = `${dep.lineId}|${dep.direction}`;
          const existing = cpGrouped.get(key);
          if (existing) existing.items.push(dep);
          else
            cpGrouped.set(key, {
              lineId: dep.lineId,
              headsign: dep.headsign,
              items: [dep],
            });
        }
        const isFav = favoriteIds.has(cpStation.id);
        return (
          <>
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-4 pt-2 pb-3 md:pt-4 dark:border-slate-700/80">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <MapPin className="h-3.5 w-3.5 text-[#006A4E] dark:text-emerald-400" />
                  <span>CP — Urbanos do Porto</span>
                </div>
                <h2 className="mt-0.5 truncate text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  {cpStation.name}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {cpStation.lines.map((lid) => {
                    const line = cpLineMap.get(lid);
                    return (
                      <button
                        key={lid}
                        type="button"
                        onClick={() => onFocusCpLine(lid)}
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-xs transition-transform hover:scale-105"
                        style={{
                          backgroundColor: line?.color ?? "#006A4E",
                          color: line?.textColor ?? "#FFFFFF",
                        }}
                      >
                        {lid}
                        <span className="font-medium opacity-95">
                          {line?.name.replace("Linha de ", "").replace("Linha do ", "")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {onPlanRouteToStop && (
                  <button
                    type="button"
                    onClick={() => {
                      const st = getCpPlannerStop(cpStation.id);
                      if (st) onPlanRouteToStop(st);
                    }}
                    title="Como ir para aqui"
                    aria-label="Como ir para aqui"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 dark:text-slate-400 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-400"
                  >
                    <Route className="h-4 w-4" />
                  </button>
                )}
                {renderCopyButton(
                  `?mode=cp&station=${encodeURIComponent(cpStation.id)}`
                )}
                <button
                  type="button"
                  onClick={() => onToggleFavorite(cpStation.id, cpStation.name)}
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
                  onClick={() => onCenterOn(cpStation.lng, cpStation.lat, 13.8)}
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

            <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
              <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-[#006A4E] dark:text-emerald-400" />
                  Próximos comboios
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                  Horário · até 59 min
                </span>
              </div>

              {cpGrouped.size === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                  Sem partidas previstas nos próximos 59 min.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {[...cpGrouped.entries()].map(([key, group]) => {
                    const line = cpLineMap.get(group.lineId);
                    return (
                      <div
                        key={key}
                        className="rounded-xl border border-slate-200/80 bg-slate-50/90 p-3 dark:border-slate-700/80 dark:bg-slate-800/70"
                      >
                        <div className="mb-2 flex items-center gap-2">
                          <span
                            className="flex h-6 shrink-0 items-center justify-center rounded-full px-2 text-[11px] font-extrabold shadow-xs"
                            style={{
                              backgroundColor: line?.color ?? "#006A4E",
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
                            const liveStatus = matchCpDepartureStatus(
                              dep,
                              cpLiveItems
                            );
                            const isCancelled = Boolean(liveStatus?.cancelled);
                            const delayMin = liveStatus?.delayMin ?? 0;
                            return (
                              <button
                                key={dep.tripId}
                                type="button"
                                onClick={() => onSelectCpTrain(dep.tripId)}
                                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold tabular-nums transition-all active:scale-95 ${
                                  isCancelled
                                    ? "bg-red-50 text-red-700 line-through ring-1 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800"
                                    : isAt
                                      ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:ring-emerald-700"
                                      : delayMin > 0
                                        ? "bg-amber-50 text-amber-900 ring-1 ring-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:ring-amber-700"
                                        : isArr
                                          ? "bg-amber-100 text-amber-800 ring-1 ring-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-700"
                                          : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-800"
                                }`}
                              >
                                {isAt && !isCancelled && (
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                )}
                                <span>
                                  {dep.scheduledClock
                                    ? `${dep.scheduledClock} · ${
                                        isAt ? "Agora" : formatEta(dep.etaSec)
                                      }`
                                    : isAt
                                      ? "Na estação"
                                      : formatEta(dep.etaSec)}
                                </span>
                                {isCancelled ? (
                                  <span className="rounded-full bg-red-600 px-1.5 py-0.2 text-[9px] font-bold no-underline text-white">
                                    Suprimido
                                  </span>
                                ) : delayMin > 0 ? (
                                  <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[9.5px] font-extrabold text-amber-800 dark:text-amber-300">
                                    +{delayMin} min
                                  </span>
                                ) : null}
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
        );
      })()}

      {/* MOBILE: Vehicle detail view (Metro, CP, STCP or UNIR) */}
      {!station && !cpStation && !activeBusStop && (train || cpTrain || activeBusVehicle) && (
        <div className="flex min-h-0 flex-1 flex-col md:hidden">
          <VehicleDetailView
            train={train}
            cpTrain={cpTrain}
            cpLiveStatus={cpLiveStatus}
            busVehicle={activeBusVehicle}
            busLineMap={
              busOperator === "unir"
                ? unirNetwork?.lineMap
                : stcpNetwork?.lineMap
            }
            lastLiveMs={
              busOperator === "unir" ? unirLastLiveMs : stcpLastLiveMs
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
            onSelectCpStation={onSelectCpStation}
            onSelectBusStop={
              busOperator === "unir" ? onPickUnirStopById : onPickStcpStopById
            }
          />
        </div>
      )}

      {/* MOBILE: Vertical Line Thermometer (Metro, CP, STCP or UNIR) */}
      {!station &&
        !cpStation &&
        !activeBusStop &&
        !train &&
        !cpTrain &&
        !activeBusVehicle &&
        focusedMetroLine && (
          <div className="flex min-h-0 flex-1 flex-col md:hidden">
            <LineThermometer
              metroLine={focusedMetroLine}
              metroTrains={activeTrains}
              metroAlerts={metroLineAlerts}
              isFavorite={Boolean(
                favoriteLineIds?.has(`metro:${focusedMetroLine.id}`)
              )}
              onToggleFavorite={
                onToggleLineFavorite
                  ? () =>
                      onToggleLineFavorite(
                        "metro",
                        focusedMetroLine.id,
                        focusedMetroLine.name,
                        focusedMetroLine.color,
                        focusedMetroLine.textColor
                      )
                  : undefined
              }
              onBack={onClearFocusedLine}
              onFitLine={onFitFocusedLine}
              onSelectMetroStation={onSelectStation}
              onSelectMetroTrain={onSelectTrain}
              onSwitchMetroLine={onFocusMetroLine}
            />
          </div>
        )}

      {!station &&
        !cpStation &&
        !activeBusStop &&
        !train &&
        !cpTrain &&
        !activeBusVehicle &&
        !focusedMetroLine &&
        focusedCpLine && (
          <div className="flex min-h-0 flex-1 flex-col md:hidden">
            <LineThermometer
              cpLine={focusedCpLine}
              cpTrains={activeCpTrains}
              isFavorite={Boolean(
                favoriteLineIds?.has(`cp:${focusedCpLine.id}`)
              )}
              onToggleFavorite={
                onToggleLineFavorite
                  ? () =>
                      onToggleLineFavorite(
                        "cp",
                        focusedCpLine.id,
                        focusedCpLine.name,
                        focusedCpLine.color,
                        focusedCpLine.textColor
                      )
                  : undefined
              }
              onBack={onClearFocusedLine}
              onFitLine={onFitFocusedLine}
              onSelectCpStation={onSelectCpStation}
              onSelectCpTrain={onSelectCpTrain}
              onSwitchCpLine={onFocusCpLine}
            />
          </div>
        )}

      {!station &&
        !cpStation &&
        !activeBusStop &&
        !train &&
        !cpTrain &&
        !activeBusVehicle &&
        !focusedMetroLine &&
        !focusedCpLine &&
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
              isFavorite={Boolean(favoriteLineIds?.has(`stcp:${stcpLine.id}`))}
              onToggleFavorite={
                onToggleLineFavorite
                  ? () =>
                      onToggleLineFavorite(
                        "stcp",
                        stcpLine.id,
                        stcpLine.name,
                        stcpLine.color,
                        stcpLine.textColor
                      )
                  : undefined
              }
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
              isFavorite={Boolean(favoriteLineIds?.has(`unir:${unirLine.id}`))}
              onToggleFavorite={
                onToggleLineFavorite
                  ? () =>
                      onToggleLineFavorite(
                        "unir",
                        unirLine.id,
                        unirLine.name,
                        unirLine.color,
                        unirLine.textColor
                      )
                  : undefined
              }
              onBack={onClearFocusedLine}
              onFitLine={onFitFocusedLine}
              onSelectBusStop={onPickUnirStopById}
              onSelectBusVehicle={onSelectUnirVehicle}
              onSwitchBusLine={onFocusUnirLine}
            />
          </div>
        )}

      {/* STCP or UNIR STOP */}
      {!station && !cpStation && !train && !cpTrain && !activeBusVehicle && activeBusStop && (() => {
        const isUnir = Boolean(unirStop);
        const op: BusOperator = isUnir ? "unir" : "stcp";
        const net = isUnir ? unirNetwork : stcpNetwork;
        const vehicles = isUnir ? unirVehiclesAtStop : stcpVehiclesAtStop;
        const fallbackColor = isUnir ? "#009B77" : "#0072CE";
        const arrivals = net
          ? net.computeStopArrivals(
              activeBusStop,
              vehicles,
              simClockSec ?? undefined
            )
          : [];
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
              <div className="flex shrink-0 items-center gap-0.5">
                {onPlanRouteToStop && (
                  <button
                    type="button"
                    onClick={() =>
                      onPlanRouteToStop({
                        key: `${op}:${activeBusStop.id}`,
                        mode: op,
                        id: activeBusStop.id,
                        name: activeBusStop.name,
                        code: activeBusStop.code,
                        lat: activeBusStop.lat,
                        lng: activeBusStop.lng,
                        lines: activeBusStop.lines,
                        normName: activeBusStop.name.toLowerCase(),
                        normCode: activeBusStop.code.toLowerCase(),
                      })
                    }
                    title="Como ir para aqui"
                    aria-label="Como ir para aqui"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 dark:text-slate-400 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-400"
                  >
                    <Route className="h-4 w-4" />
                  </button>
                )}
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

            <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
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
                  Todas as linhas · até 59 min
                </span>
              </div>
              {arrivals.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                  Sem autocarros a aproximar-se nos próximos 59 min.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {arrivals.map((arr) => {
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
                            {arr.isLive && arr.delayMin && arr.delayMin >= 3 && (
                              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                +{arr.delayMin} min
                              </span>
                            )}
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
      </div>
    </aside>
  );
}
