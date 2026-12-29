"use client";

import { useRef, useState } from "react";
import { Check, ChevronLeft, Link2, Maximize2 } from "lucide-react";
import { lineMap, stationMap } from "@/lib/metro-engine";
import {
  getLineStopsForDirection,
  stcpLineMap,
  stcpStopMap,
} from "@/lib/stcp-engine";
import type { ActiveTrain, LineId, MetroLine } from "@/types/metro";
import type { StcpLine, StcpVehicle } from "@/types/stcp";

const ROW_HEIGHT = 44; // px per station/stop row

interface LineThermometerProps {
  metroLine?: MetroLine;
  metroTrains?: ActiveTrain[];
  stcpLine?: StcpLine;
  stcpVehicles?: StcpVehicle[];
  onBack: () => void;
  onFitLine: () => void;
  onSelectMetroStation?: (stationId: string) => void;
  onSelectMetroTrain?: (tripId: string) => void;
  onSwitchMetroLine?: (lineId: LineId) => void;
  onSelectStcpStop?: (stopId: string) => void;
  onSelectStcpVehicle?: (vehicleId: string) => void;
  onSwitchStcpLine?: (lineId: string) => void;
  compactHeader?: boolean;
}

export default function LineThermometer({
  metroLine,
  metroTrains = [],
  stcpLine,
  stcpVehicles = [],
  onBack,
  onFitLine,
  onSelectMetroStation,
  onSelectMetroTrain,
  onSwitchMetroLine,
  onSelectStcpStop,
  onSelectStcpVehicle,
  onSwitchStcpLine,
}: LineThermometerProps) {
  const [stcpDir, setStcpDir] = useState<0 | 1>(0);
  const [copiedQuery, setCopiedQuery] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isMetro = Boolean(metroLine);
  const color = metroLine?.color ?? stcpLine?.color ?? "#0072CE";
  const textColor = metroLine?.textColor ?? stcpLine?.textColor ?? "#FFFFFF";
  const badgeText = metroLine?.shortName ?? stcpLine?.id ?? "";
  const title = metroLine?.name ?? `STCP ${stcpLine?.id ?? ""}`;
  const subtitle = metroLine
    ? `${metroLine.terminals[0]} – ${metroLine.terminals[1]}`
    : stcpLine
      ? `${stcpLine.terminals[0]} – ${stcpLine.terminals[1]}`
      : "";
  const shareQuery = metroLine
    ? `?mode=metro&line=${encodeURIComponent(metroLine.id)}`
    : `?mode=stcp&line=${encodeURIComponent(stcpLine?.id ?? "")}`;

  const handleCopyLink = () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${window.location.pathname}${shareQuery}`;
    const finish = () => {
      setCopiedQuery(shareQuery);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedQuery((cur) => (cur === shareQuery ? null : cur));
      }, 2000);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(finish).catch(() => {});
    }
  };

  const isCopied = copiedQuery === shareQuery;

  // Build ordered rows for Metro or STCP
  const metroRows = metroLine
    ? metroLine.stationIds
        .map((id) => stationMap.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
    : [];

  const stcpRows = stcpLine ? getLineStopsForDirection(stcpLine, stcpDir) : [];
  const totalStops = isMetro ? metroRows.length : stcpRows.length;

  // Compute live vehicle markers positioned proportionally along the vertical track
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
          tr.status === "stopped" ? `Parado: ${tr.fromStationName}` : `Próx.: ${tr.toStationName}`
        })`,
        offsetX: goingDown ? 5 : -5,
      });
    }
  }

  const stcpMarkers: {
    id: string;
    topPx: number;
    goingDown: boolean;
    title: string;
  }[] = [];

  if (stcpLine && stcpRows.length >= 2) {
    const dirVehicles = stcpVehicles.filter(
      (v) => v.lineId === stcpLine.id && v.direction === stcpDir
    );
    const idxByName = new Map<string, number>();
    stcpRows.forEach((s, i) => {
      if (!idxByName.has(s.name)) idxByName.set(s.name, i);
    });

    for (const v of dirVehicles) {
      const fromIdx = idxByName.get(v.fromStopName);
      const toIdx = idxByName.get(v.toStopName);
      if (fromIdx === undefined && toIdx === undefined) continue;
      const a = fromIdx ?? toIdx ?? 0;
      const b = toIdx ?? fromIdx ?? 0;
      const fracIdx =
        v.status === "stopped"
          ? a
          : a + (b - a) * Math.max(0, Math.min(1, v.segmentProgress));
      stcpMarkers.push({
        id: v.id,
        topPx: fracIdx * ROW_HEIGHT + ROW_HEIGHT / 2,
        goingDown: true,
        title: `${v.lineId} → ${v.headsign} (${
          v.status === "stopped" ? `Parado: ${v.fromStopName}` : `Próx.: ${v.toStopName}`
        })`,
      });
    }
  }

  const activeCount = isMetro
    ? metroTrains.filter((t) => t.lineId === metroLine?.id).length
    : stcpVehicles.filter((v) => v.lineId === stcpLine?.id).length;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Fixed Header */}
      <div className="shrink-0 border-b border-black/6 px-3 pt-3 pb-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label="Voltar às linhas"
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 transition-colors hover:bg-slate-200 active:scale-95"
            >
              <ChevronLeft className="h-4.5 w-4.5" />
            </button>
            <span
              className={`mt-0.5 flex shrink-0 items-center justify-center rounded-full font-extrabold shadow-xs ring-2 ring-white ${
                isMetro ? "h-8 w-8 text-sm" : "h-7 min-w-[2.5rem] px-2 text-xs"
              }`}
              style={{ backgroundColor: color, color: textColor }}
            >
              {badgeText}
            </span>
            <div className="min-w-0 leading-tight">
              <h2 className="truncate text-sm font-bold text-slate-900">
                {title}
              </h2>
              <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500">
                {subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleCopyLink}
              aria-label={isCopied ? "Link copiado" : "Copiar link da linha"}
              title={isCopied ? "Link copiado!" : "Copiar link da linha"}
              className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors ${
                isCopied
                  ? "bg-emerald-50 text-emerald-600"
                  : "text-slate-500 hover:bg-slate-100 hover:text-sky-600"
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
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-700 transition-colors hover:bg-slate-200 active:scale-95"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Live vehicle counter */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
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
                : `${activeCount} ${activeCount === 1 ? "autocarro a circular" : "autocarros a circular"}`}
            </span>
          </div>
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
            {isMetro ? "Estações" : "Paragens"} · {totalStops}
          </span>
        </div>

        {/* STCP Direction Toggle */}
        {!isMetro && stcpLine && (
          <div className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setStcpDir(0)}
              className={`truncate rounded-lg px-2 py-1 text-[11px] font-bold transition-all ${
                stcpDir === 0
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              → {stcpLine.terminals[1]}
            </button>
            <button
              type="button"
              onClick={() => setStcpDir(1)}
              className={`truncate rounded-lg px-2 py-1 text-[11px] font-bold transition-all ${
                stcpDir === 1
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              → {stcpLine.terminals[0]}
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Vertical Thermometer */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        <div
          className="relative"
          style={{ height: totalStops * ROW_HEIGHT }}
        >
          {/* Continuous Vertical Line */}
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

          {/* Station / Stop Rows */}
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
                    className="flex items-center justify-between gap-2 rounded-xl pr-2 pl-1 transition-colors hover:bg-slate-100/80"
                    style={{ height: ROW_HEIGHT }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectMetroStation?.(station.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <span className="flex w-10 shrink-0 justify-center">
                        <span
                          className={`relative z-10 rounded-full bg-white transition-transform ${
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
                            ? "font-bold text-slate-900"
                            : "font-medium text-slate-700"
                        }`}
                      >
                        {station.name}
                      </span>
                    </button>

                    {/* Transfer Badges */}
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
            : stcpLine
              ? stcpRows.map((stop, idx) => {
                  const fullStop = stcpStopMap.get(stop.id);
                  const allLinesHere = fullStop?.lines ?? [stcpLine.id];
                  const transferLines = allLinesHere.filter(
                    (l) => l !== stcpLine.id
                  );
                  const isTransfer = transferLines.length > 0;
                  const isTerminal = idx === 0 || idx === stcpRows.length - 1;
                  const shown = transferLines.slice(0, 3);
                  const extra = transferLines.length - shown.length;

                  return (
                    <div
                      key={`${stop.id}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-xl pr-2 pl-1 transition-colors hover:bg-slate-100/80"
                      style={{ height: ROW_HEIGHT }}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectStcpStop?.(stop.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span className="flex w-10 shrink-0 justify-center">
                          <span
                            className={`relative z-10 rounded-full bg-white ${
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
                                ? "font-bold text-slate-900"
                                : "font-medium text-slate-700"
                            }`}
                          >
                            {stop.name}
                          </span>
                          <span className="shrink-0 font-mono text-[9.5px] font-semibold text-slate-400">
                            {stop.code}
                          </span>
                        </div>
                      </button>

                      {/* Transfer Badges (up to 3 + "+N") */}
                      {shown.length > 0 && (
                        <div className="flex shrink-0 items-center gap-1">
                          {shown.map((lid) => {
                            const tLine = stcpLineMap.get(lid);
                            return (
                              <button
                                key={lid}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSwitchStcpLine?.(lid);
                                }}
                                title={`Mudar para STCP ${lid}`}
                                className="rounded-full px-1.5 py-0.5 text-[9px] font-extrabold shadow-xs transition-transform hover:scale-105 active:scale-95"
                                style={{
                                  backgroundColor: tLine?.color ?? "#0072CE",
                                  color: tLine?.textColor ?? "#FFFFFF",
                                }}
                              >
                                {lid}
                              </button>
                            );
                          })}
                          {extra > 0 && (
                            <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">
                              +{extra}
                            </span>
                          )}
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
                  className="absolute z-20 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-md ring-2 ring-white transition-[top,transform] duration-300 ease-linear hover:scale-115 active:scale-95"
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
            : stcpMarkers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectStcpVehicle?.(m.id)}
                  title={m.title}
                  aria-label={m.title}
                  className="absolute z-20 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-md ring-2 ring-white transition-[top,transform] duration-300 ease-linear hover:scale-115 active:scale-95"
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
