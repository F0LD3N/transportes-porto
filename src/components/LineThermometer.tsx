"use client";

import { useState } from "react";
import { AlertTriangle, Check, ChevronLeft, Link2, Maximize2, Star } from "lucide-react";
import { useCopyLink } from "@/hooks/useCopyLink";
import { getBusLineStopsForDirection } from "@/lib/bus-engine";
import { cpLineMap, cpStationMap } from "@/lib/cp-engine";
import type { MetroLineAlert } from "@/lib/metro-alerts";
import { lineMap, stationMap } from "@/lib/metro-engine";
import type { BusLine, BusOperator, BusStopWithLines, BusVehicle } from "@/types/bus";
import type { ActiveCpTrain, CpLine, CpLineId } from "@/types/cp";
import type { ActiveTrain, LineId, MetroLine } from "@/types/metro";

const ROW_HEIGHT = 44; // px per station/stop row

interface LineThermometerProps {
  metroLine?: MetroLine;
  metroTrains?: ActiveTrain[];
  metroAlerts?: MetroLineAlert[];
  cpLine?: CpLine;
  cpTrains?: ActiveCpTrain[];
  busOperator?: BusOperator;
  busLine?: BusLine;
  busVehicles?: BusVehicle[];
  busStopMap?: Map<string, BusStopWithLines>;
  busLineMap?: Map<string, BusLine>;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onBack: () => void;
  onFitLine: () => void;
  onSelectMetroStation?: (stationId: string) => void;
  onSelectMetroTrain?: (tripId: string) => void;
  onSwitchMetroLine?: (lineId: LineId) => void;
  onSelectCpStation?: (stationId: string) => void;
  onSelectCpTrain?: (tripId: string) => void;
  onSwitchCpLine?: (lineId: CpLineId) => void;
  onSelectBusStop?: (stopId: string) => void;
  onSelectBusVehicle?: (vehicleId: string) => void;
  onSwitchBusLine?: (lineId: string) => void;
}

export default function LineThermometer({
  metroLine,
  metroTrains = [],
  metroAlerts = [],
  cpLine,
  cpTrains = [],
  busOperator = "stcp",
  busLine,
  busVehicles = [],
  busStopMap,
  busLineMap,
  isFavorite = false,
  onToggleFavorite,
  onBack,
  onFitLine,
  onSelectMetroStation,
  onSelectMetroTrain,
  onSwitchMetroLine,
  onSelectCpStation,
  onSelectCpTrain,
  onSwitchCpLine,
  onSelectBusStop,
  onSelectBusVehicle,
  onSwitchBusLine,
}: LineThermometerProps) {
  const [busDir, setBusDir] = useState<0 | 1>(0);
  const { copiedQuery, copyLink } = useCopyLink();

  const isMetro = Boolean(metroLine);
  const isCp = Boolean(cpLine);
  const isRail = isMetro || isCp;
  const opLabel = busOperator === "unir" ? "UNIR" : "STCP";
  const fallbackColor = isCp
    ? "#006A4E"
    : busOperator === "unir"
      ? "#009B77"
      : "#0072CE";

  const color = metroLine?.color ?? cpLine?.color ?? busLine?.color ?? fallbackColor;
  const textColor =
    metroLine?.textColor ?? cpLine?.textColor ?? busLine?.textColor ?? "#FFFFFF";
  const badgeText = metroLine?.shortName ?? cpLine?.shortName ?? busLine?.id ?? "";
  const title = metroLine?.name ?? cpLine?.name ?? `${opLabel} ${busLine?.id ?? ""}`;
  const subtitle = metroLine
    ? `${metroLine.terminals[0]} – ${metroLine.terminals[1]}`
    : cpLine
      ? `${cpLine.terminals[0]} – ${cpLine.terminals[1]}`
      : busLine
        ? `${busLine.terminals[0]} – ${busLine.terminals[1]}`
        : "";
  const shareQuery = metroLine
    ? `?mode=metro&line=${encodeURIComponent(metroLine.id)}`
    : cpLine
      ? `?mode=cp&line=${encodeURIComponent(cpLine.id)}`
      : `?mode=${busOperator}&line=${encodeURIComponent(busLine?.id ?? "")}`;
  const isCopied = copiedQuery === shareQuery;

  const metroRows = metroLine
    ? metroLine.stationIds
        .map((id) => stationMap.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
    : [];

  const cpRows = cpLine
    ? cpLine.stationIds
        .map((id) => cpStationMap.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
    : [];

  const busRows = busLine ? getBusLineStopsForDirection(busLine, busDir) : [];
  const totalStops = isMetro
    ? metroRows.length
    : isCp
      ? cpRows.length
      : busRows.length;

  const metroMarkers: {
    id: string;
    topPx: number;
    goingDown: boolean;
    title: string;
    offsetX: number;
  }[] = [];

  if (metroLine && metroRows.length >= 2) {
    const idxById = new Map<string, number>();
    metroRows.forEach((s, i) => idxById.set(s.id, i));

    for (const tr of metroTrains) {
      if (tr.lineId !== metroLine.id) continue;
      const fromIdx = idxById.get(tr.fromStationId);
      const toIdx = idxById.get(tr.toStationId);
      if (fromIdx === undefined && toIdx === undefined) continue;
      const a = fromIdx ?? toIdx ?? 0;
      const b = toIdx ?? fromIdx ?? 0;
      const fracIdx =
        tr.status === "stopped"
          ? a
          : a + (b - a) * Math.max(0, Math.min(1, tr.segmentProgress));
      const goingDown = tr.direction === 0;
      metroMarkers.push({
        id: tr.tripId,
        topPx: fracIdx * ROW_HEIGHT + ROW_HEIGHT / 2,
        goingDown,
        title: `${tr.lineId} → ${tr.headsign} (${
          tr.status === "stopped"
            ? `Parado: ${tr.fromStationName}`
            : `Próx.: ${tr.toStationName}`
        })`,
        offsetX: goingDown ? 5 : -5,
      });
    }
  }

  const busMarkers: {
    id: string;
    topPx: number;
    title: string;
  }[] = [];

  if (busLine && busRows.length >= 2) {
    const dirVehicles = busVehicles.filter(
      (v) => v.lineId === busLine.id && v.direction === busDir
    );
    const idxById = new Map<string, number>();
    const idxByName = new Map<string, number>();
    busRows.forEach((s, i) => {
      if (!idxById.has(s.id)) idxById.set(s.id, i);
      if (!idxByName.has(s.name)) idxByName.set(s.name, i);
    });

    for (const v of dirVehicles) {
      const fromIdx = idxById.get(v.fromStopId) ?? idxByName.get(v.fromStopName);
      const toIdx = idxById.get(v.toStopId) ?? idxByName.get(v.toStopName);
      if (fromIdx === undefined && toIdx === undefined) continue;
      const a = fromIdx ?? toIdx ?? 0;
      const b = toIdx ?? fromIdx ?? 0;
      const fracIdx =
        v.status === "stopped"
          ? a
          : a + (b - a) * Math.max(0, Math.min(1, v.segmentProgress));
      busMarkers.push({
        id: v.id,
        topPx: fracIdx * ROW_HEIGHT + ROW_HEIGHT / 2,
        title: `${v.lineId} → ${v.headsign} (${
          v.status === "stopped"
            ? `Parado: ${v.fromStopName}`
            : `Próx.: ${v.toStopName}`
        })`,
      });
    }
  }

  const cpMarkers: {
    id: string;
    topPx: number;
    goingDown: boolean;
    title: string;
    offsetX: number;
  }[] = [];

  if (cpLine && cpRows.length >= 2) {
    const idxById = new Map<string, number>();
    cpRows.forEach((s, i) => idxById.set(s.id, i));

    for (const tr of cpTrains) {
      if (tr.lineId !== cpLine.id) continue;
      const fromIdx = idxById.get(tr.fromStationId);
      const toIdx = idxById.get(tr.toStationId);
      if (fromIdx === undefined && toIdx === undefined) continue;
      const a = fromIdx ?? toIdx ?? 0;
      const b = toIdx ?? fromIdx ?? 0;
      const fracIdx =
        tr.status === "stopped"
          ? a
          : a + (b - a) * Math.max(0, Math.min(1, tr.segmentProgress));
      const goingDown = tr.direction === 0;
      cpMarkers.push({
        id: tr.tripId,
        topPx: fracIdx * ROW_HEIGHT + ROW_HEIGHT / 2,
        goingDown,
        title: `${tr.lineId} → ${tr.headsign} (${
          tr.status === "stopped"
            ? `Parado: ${tr.fromStationName}`
            : `Próx.: ${tr.toStationName}`
        })`,
        offsetX: goingDown ? 5 : -5,
      });
    }
  }

  const activeCount = isMetro
    ? metroTrains.filter((t) => t.lineId === metroLine?.id).length
    : isCp
      ? cpTrains.filter((t) => t.lineId === cpLine?.id).length
      : busVehicles.filter((v) => v.lineId === busLine?.id).length;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Fixed Header */}
      <div className="shrink-0 border-b border-black/6 px-3 pt-3 pb-2.5 dark:border-white/10">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label="Voltar às linhas"
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 transition-colors hover:bg-slate-200 active:scale-95 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ChevronLeft className="h-4.5 w-4.5" />
            </button>
            <span
              className={`mt-0.5 flex shrink-0 items-center justify-center rounded-full font-extrabold shadow-xs ring-2 ring-white dark:ring-slate-900 ${
                isMetro ? "h-8 w-8 text-sm" : "h-7 min-w-[2.75rem] px-2 text-xs"
              }`}
              style={{ backgroundColor: color, color: textColor }}
            >
              {badgeText}
            </span>
            <div className="min-w-0 leading-tight">
              <h2 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                {title}
              </h2>
              <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onToggleFavorite && (
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-label={
                  isFavorite
                    ? "Remover linha dos favoritos"
                    : "Guardar linha nos favoritos"
                }
                title={
                  isFavorite
                    ? "Remover dos favoritos"
                    : "Guardar nos favoritos"
                }
                className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-amber-500 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <Star
                  className={`h-4 w-4 ${
                    isFavorite ? "fill-amber-400 text-amber-500" : ""
                  }`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={() => copyLink(shareQuery)}
              aria-label={isCopied ? "Link copiado" : "Copiar link da linha"}
              title={isCopied ? "Link copiado!" : "Copiar link da linha"}
              className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors ${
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
            <button
              type="button"
              onClick={onFitLine}
              aria-label="Enquadrar linha no mapa"
              title="Enquadrar linha no mapa"
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-700 transition-colors hover:bg-slate-200 active:scale-95 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Live vehicle counter */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <span className="relative flex h-2 w-2 shrink-0">
              <span
                className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-65"
                style={{ backgroundColor: color }}
              />
              <span
                className="relative inline-flex h-2 w-2 rounded-full"
                style={{ backgroundColor: color }}
              />
            </span>
            <span className="tabular-nums">
              {isMetro
                ? `${activeCount} ${activeCount === 1 ? "metro a circular" : "metros a circular"}`
                : isCp
                  ? `${activeCount} ${activeCount === 1 ? "comboio a circular" : "comboios a circular"}`
                  : `${activeCount} ${activeCount === 1 ? "autocarro a circular" : "autocarros a circular"}`}
            </span>
          </div>
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
            {isRail ? "Estações" : "Paragens"} · {totalStops}
          </span>
        </div>

        {/* Metro line active disruption banner (when present) */}
        {isMetro && metroLine && (() => {
          const lineAlerts = metroAlerts.filter((a) =>
            a.lines.includes(metroLine.id)
          );
          if (lineAlerts.length === 0) return null;
          const top = lineAlerts[0];
          const isCritical = top.severity === "critical";
          return (
            <div
              className={`mt-2 flex items-start gap-2 rounded-xl border px-2.5 py-2 text-[11px] leading-snug ${
                isCritical
                  ? "border-red-200 bg-red-50 text-red-900 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-200"
                  : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
              }`}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="min-w-0">
                <div className="font-bold">{top.title}</div>
                <p className="mt-0.5 opacity-90">{top.message}</p>
              </div>
            </div>
          );
        })()}

        {/* Bus Direction Toggle */}
        {!isRail && busLine && (
          <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setBusDir(0)}
              className={`truncate rounded-lg px-2 py-1 text-[11px] font-bold transition-all ${
                busDir === 0
                  ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              → {busLine.terminals[1]}
            </button>
            <button
              type="button"
              onClick={() => setBusDir(1)}
              className={`truncate rounded-lg px-2 py-1 text-[11px] font-bold transition-all ${
                busDir === 1
                  ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              → {busLine.terminals[0]}
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Vertical Thermometer */}
      <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
        <div
          className="relative"
          style={{ height: totalStops * ROW_HEIGHT }}
        >
          {totalStops >= 2 && (
            <div
              className="pointer-events-none absolute w-1 rounded-full"
              style={{
                left: 22,
                top: ROW_HEIGHT / 2,
                height: (totalStops - 1) * ROW_HEIGHT,
                backgroundColor: color,
              }}
            />
          )}

          {isMetro && metroLine
            ? metroRows.map((station, idx) => {
                const transferLines = station.lines.filter(
                  (l) => l !== metroLine.id
                );
                const isTransfer = transferLines.length > 0;
                const isTerminal = idx === 0 || idx === metroRows.length - 1;
                return (
                  <div
                    key={station.id}
                    className="flex items-center justify-between gap-2 rounded-xl pr-2 pl-1 transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800/70"
                    style={{ height: ROW_HEIGHT }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectMetroStation?.(station.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <span className="flex w-10 shrink-0 justify-center">
                        <span
                          className={`relative z-10 rounded-full bg-white dark:bg-slate-900 ${
                            isTerminal
                              ? "h-4 w-4 border-[3px]"
                              : "h-3.5 w-3.5 border-[2.5px]"
                          }`}
                          style={{
                            borderColor: isTransfer ? "#0f172a" : color,
                          }}
                        />
                      </span>
                      <span
                        className={`truncate text-[13px] ${
                          isTerminal || isTransfer
                            ? "font-bold text-slate-900 dark:text-slate-100"
                            : "font-medium text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        {station.name}
                      </span>
                    </button>

                    {transferLines.length > 0 && (
                      <div className="flex shrink-0 items-center gap-1">
                        {transferLines.map((lid) => {
                          const tLine = lineMap.get(lid);
                          return (
                            <button
                              key={lid}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSwitchMetroLine?.(lid);
                              }}
                              title={`Mudar para Linha ${lid}`}
                              className="flex h-5 w-5 items-center justify-center rounded-full text-[9.5px] font-extrabold shadow-xs transition-transform hover:scale-110 active:scale-95"
                              style={{
                                backgroundColor: tLine?.color ?? "#64748b",
                                color: tLine?.textColor ?? "#FFFFFF",
                              }}
                            >
                              {lid}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            : busLine
              ? busRows.map((stop, idx) => {
                  const fullStop = busStopMap?.get(stop.id);
                  const allLinesHere = fullStop?.lines ?? [busLine.id];
                  const transferLines = allLinesHere.filter(
                    (l) => l !== busLine.id
                  );
                  const isTransfer = transferLines.length > 0;
                  const isTerminal = idx === 0 || idx === busRows.length - 1;
                  const shown = transferLines.slice(0, 3);
                  const extra = transferLines.length - shown.length;

                  return (
                    <div
                      key={`${stop.id}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-xl pr-2 pl-1 transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800/70"
                      style={{ height: ROW_HEIGHT }}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectBusStop?.(stop.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span className="flex w-10 shrink-0 justify-center">
                          <span
                            className={`relative z-10 rounded-full bg-white dark:bg-slate-900 ${
                              isTerminal
                                ? "h-4 w-4 border-[3px]"
                                : "h-3.5 w-3.5 border-[2.5px]"
                            }`}
                            style={{
                              borderColor: isTransfer ? "#0f172a" : color,
                            }}
                          />
                        </span>
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`truncate text-[12.5px] ${
                              isTerminal || isTransfer
                                ? "font-bold text-slate-900 dark:text-slate-100"
                                : "font-medium text-slate-700 dark:text-slate-300"
                            }`}
                          >
                            {stop.name}
                          </span>
                          <span className="shrink-0 font-mono text-[9.5px] font-semibold text-slate-400">
                            {stop.code}
                          </span>
                        </div>
                      </button>

                      {shown.length > 0 && (
                        <div className="flex shrink-0 items-center gap-1">
                          {shown.map((lid) => {
                            const tLine = busLineMap?.get(lid);
                            return (
                              <button
                                key={lid}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSwitchBusLine?.(lid);
                                }}
                                title={`Mudar para ${opLabel} ${lid}`}
                                className="rounded-full px-1.5 py-0.5 text-[9px] font-extrabold shadow-xs transition-transform hover:scale-105 active:scale-95"
                                style={{
                                  backgroundColor: tLine?.color ?? fallbackColor,
                                  color: tLine?.textColor ?? "#FFFFFF",
                                }}
                              >
                                {lid}
                              </button>
                            );
                          })}
                          {extra > 0 && (
                            <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                              +{extra}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              : null}

          {isCp && cpLine
            ? cpRows.map((station, idx) => {
                const transferLines = station.lines.filter(
                  (l) => l !== cpLine.id
                );
                const isTransfer = transferLines.length > 0;
                const isTerminal = idx === 0 || idx === cpRows.length - 1;
                return (
                  <div
                    key={station.id}
                    className="flex items-center justify-between gap-2 rounded-xl pr-2 pl-1 transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800/70"
                    style={{ height: ROW_HEIGHT }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectCpStation?.(station.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <span className="flex w-10 shrink-0 justify-center">
                        <span
                          className={`relative z-10 rounded-full bg-white dark:bg-slate-900 ${
                            isTerminal
                              ? "h-4 w-4 border-[3px]"
                              : "h-3.5 w-3.5 border-[2.5px]"
                          }`}
                          style={{
                            borderColor: isTransfer ? "#0f172a" : color,
                          }}
                        />
                      </span>
                      <span
                        className={`truncate text-[13px] ${
                          isTerminal || isTransfer
                            ? "font-bold text-slate-900 dark:text-slate-100"
                            : "font-medium text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        {station.name}
                      </span>
                    </button>

                    {transferLines.length > 0 && (
                      <div className="flex shrink-0 items-center gap-1">
                        {transferLines.map((lid) => {
                          const tLine = cpLineMap.get(lid);
                          return (
                            <button
                              key={lid}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSwitchCpLine?.(lid);
                              }}
                              title={`Mudar para ${tLine?.name ?? lid}`}
                              className="rounded-full px-1.5 py-0.5 text-[9px] font-extrabold shadow-xs transition-transform hover:scale-105 active:scale-95"
                              style={{
                                backgroundColor: tLine?.color ?? "#006A4E",
                                color: tLine?.textColor ?? "#FFFFFF",
                              }}
                            >
                              {lid}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            : null}

          {/* Live Vehicle Markers overlaid on vertical line */}
          {isMetro
            ? metroMarkers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMetroTrain?.(m.id)}
                  title={m.title}
                  aria-label={m.title}
                  className="absolute z-20 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-md ring-2 ring-white transition-[top,transform] duration-300 ease-linear hover:scale-115 active:scale-95 dark:ring-slate-900"
                  style={{
                    left: 24 + m.offsetX,
                    top: m.topPx,
                    backgroundColor: color,
                    color: textColor,
                  }}
                >
                  <span className="text-[10.5px] leading-none font-black">
                    {m.goingDown ? "▼" : "▲"}
                  </span>
                </button>
              ))
            : isCp
              ? cpMarkers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectCpTrain?.(m.id)}
                    title={m.title}
                    aria-label={m.title}
                    className="absolute z-20 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-md ring-2 ring-white transition-[top,transform] duration-300 ease-linear hover:scale-115 active:scale-95 dark:ring-slate-900"
                    style={{
                      left: 24 + m.offsetX,
                      top: m.topPx,
                      backgroundColor: color,
                      color: textColor,
                    }}
                  >
                    <span className="text-[10.5px] leading-none font-black">
                      {m.goingDown ? "▼" : "▲"}
                    </span>
                  </button>
                ))
              : busMarkers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectBusVehicle?.(m.id)}
                  title={m.title}
                  aria-label={m.title}
                  className="absolute z-20 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-md ring-2 ring-white transition-[top,transform] duration-300 ease-linear hover:scale-115 active:scale-95 dark:ring-slate-900"
                  style={{
                    left: 24,
                    top: m.topPx,
                    backgroundColor: color,
                    color: textColor,
                  }}
                >
                  <span className="text-[10.5px] leading-none font-black">
                    ▼
                  </span>
                </button>
              ))}
        </div>
      </div>
    </div>
  );
}
