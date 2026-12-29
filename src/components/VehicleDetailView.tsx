"use client";

import { useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  Eye,
  EyeOff,
  Link2,
  Maximize2,
} from "lucide-react";
import {
  formatDistance,
  getTrainUpcomingStops,
  lineMap,
} from "@/lib/metro-engine";
import {
  getStcpVehicleUpcomingStops,
  stcpLineMap,
} from "@/lib/stcp-engine";
import type { ActiveTrain } from "@/types/metro";
import type { StcpVehicle } from "@/types/stcp";

interface VehicleDetailViewProps {
  train?: ActiveTrain | null;
  stcpVehicle?: StcpVehicle | null;
  isFollowing: boolean;
  onToggleFollow: () => void;
  onShowFullLine: () => void;
  onBack: () => void;
  onSelectMetroStation?: (stationId: string) => void;
  onSelectStcpStop?: (stopId: string) => void;
}

function formatMinLabel(etaSec: number): string {
  if (etaSec <= 25) return "Agora";
  return `${Math.max(1, Math.round(etaSec / 60))} min`;
}

export default function VehicleDetailView({
  train,
  stcpVehicle,
  isFollowing,
  onToggleFollow,
  onShowFullLine,
  onBack,
  onSelectMetroStation,
  onSelectStcpStop,
}: VehicleDetailViewProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (!train && !stcpVehicle) return null;

  const isMetro = Boolean(train);
  const line = train
    ? lineMap.get(train.lineId)
    : stcpVehicle
      ? stcpLineMap.get(stcpVehicle.lineId)
      : undefined;

  const color = line?.color ?? "#0072CE";
  const textColor = line?.textColor ?? "#FFFFFF";
  const badgeText = train ? train.lineId : (stcpVehicle?.lineId ?? "");
  const headsign = train ? train.headsign : (stcpVehicle?.headsign ?? "");
  const isStopped = train
    ? train.status === "stopped"
    : stcpVehicle?.status === "stopped";
  const fromName = train
    ? train.fromStationName
    : (stcpVehicle?.fromStopName ?? "");
  const toName = train ? train.toStationName : (stcpVehicle?.toStopName ?? "");
  const distM = train
    ? train.distanceToNextM
    : (stcpVehicle?.distanceToNextM ?? 0);
  const pct = Math.round(
    Math.max(
      0,
      Math.min(
        1,
        train ? train.segmentProgress : (stcpVehicle?.segmentProgress ?? 0)
      )
    ) * 100
  );
  const shareQuery = train
    ? `?mode=metro&line=${encodeURIComponent(train.lineId)}`
    : `?mode=stcp&line=${encodeURIComponent(stcpVehicle?.lineId ?? "")}`;

  const upcomingMetro = train ? getTrainUpcomingStops(train) : [];
  const upcomingStcp = stcpVehicle
    ? getStcpVehicleUpcomingStops(stcpVehicle)
    : [];

  const totalUpcoming = isMetro ? upcomingMetro.length : upcomingStcp.length;
  const visibleCount = 6;
  const hiddenCount = Math.max(0, totalUpcoming - visibleCount);

  const handleCopy = () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${window.location.pathname}${shareQuery}`;
    navigator.clipboard
      ?.writeText(url)
      .then(() => {
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Fixed Header */}
      <div className="shrink-0 border-b border-black/6 px-3 pt-3 pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label="Voltar"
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
                para {headsign}
              </h2>
              <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isStopped ? "bg-emerald-500" : "animate-pulse bg-sky-500"
                  }`}
                />
                <span
                  className={`truncate ${
                    isStopped ? "text-emerald-700" : "text-slate-600"
                  }`}
                >
                  {isStopped
                    ? `Parado: ${fromName}`
                    : `Em movimento · ${formatDistance(distM)}`}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            aria-label={copied ? "Link copiado" : "Copiar link"}
            title={copied ? "Link copiado!" : "Copiar link"}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
              copied
                ? "bg-emerald-50 text-emerald-600"
                : "text-slate-500 hover:bg-slate-100 hover:text-sky-600"
            }`}
          >
            {copied ? (
              <Check className="h-4 w-4" />
            ) : (
              <Link2 className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Segment Progress Bar */}
        <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/90 p-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-700">
            <span className="truncate">{fromName}</span>
            <span className="truncate text-right">{toName}</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full transition-all duration-300 ease-linear"
              style={{ width: `${pct}%`, backgroundColor: color }}
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onToggleFollow}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 ${
              isFollowing
                ? "bg-slate-900 text-white shadow-sm hover:bg-slate-800"
                : "bg-slate-100 text-slate-800 ring-1 ring-slate-200 hover:bg-slate-200"
            }`}
          >
            {isFollowing ? (
              <>
                <EyeOff className="h-3.5 w-3.5" />
                <span>Parar de seguir</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" />
                <span>Seguir</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onShowFullLine}
            className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white text-xs font-bold text-slate-800 ring-1 ring-slate-200 transition-all hover:bg-slate-50 active:scale-95"
          >
            <Maximize2 className="h-3.5 w-3.5 text-sky-600" />
            <span>Linha completa</span>
          </button>
        </div>
      </div>

      {/* Scrollable Upcoming Stops List */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5">
        <div className="mb-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
          {isMetro ? "Próximas estações" : "Próximas paragens"}
        </div>

        {totalUpcoming === 0 ? (
          <div className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
            Chegou ao destino final.
          </div>
        ) : (
          <ol className="flex flex-col">
            {isMetro
              ? upcomingMetro.slice(0, visibleCount).map((st, idx, arr) => {
                  const isFirst = idx === 0;
                  const isLast = idx === arr.length - 1 && hiddenCount === 0;
                  return (
                    <li key={`${st.stationId}-${idx}`} className="flex">
                      <div className="mr-3 flex flex-col items-center">
                        <span
                          className={`z-10 mt-2.5 rounded-full bg-white ${
                            isFirst
                              ? "h-3.5 w-3.5 border-[3px]"
                              : "h-3 w-3 border-[2.5px]"
                          }`}
                          style={{ borderColor: color }}
                        />
                        {!isLast && (
                          <span
                            className="w-0.5 flex-1 opacity-75"
                            style={{ backgroundColor: color }}
                          />
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectMetroStation?.(st.stationId)}
                        className="mb-1 flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-100"
                      >
                        <span
                          className={`truncate text-xs ${
                            isFirst
                              ? "font-bold text-slate-900"
                              : "font-medium text-slate-700"
                          }`}
                        >
                          {st.stationName}
                        </span>
                        <span
                          className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                            isFirst && st.etaSec <= 25
                              ? "text-emerald-700"
                              : "text-slate-600"
                          }`}
                        >
                          {formatMinLabel(st.etaSec)}
                        </span>
                      </button>
                    </li>
                  );
                })
              : upcomingStcp.slice(0, visibleCount).map((st, idx, arr) => {
                  const isFirst = idx === 0;
                  const isLast = idx === arr.length - 1 && hiddenCount === 0;
                  return (
                    <li key={`${st.stopId}-${idx}`} className="flex">
                      <div className="mr-3 flex flex-col items-center">
                        <span
                          className={`z-10 mt-2.5 rounded-full bg-white ${
                            isFirst
                              ? "h-3.5 w-3.5 border-[3px]"
                              : "h-3 w-3 border-[2.5px]"
                          }`}
                          style={{ borderColor: color }}
                        />
                        {!isLast && (
                          <span
                            className="w-0.5 flex-1 opacity-75"
                            style={{ backgroundColor: color }}
                          />
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectStcpStop?.(st.stopId)}
                        className="mb-1 flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-100"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`truncate text-xs ${
                              isFirst
                                ? "font-bold text-slate-900"
                                : "font-medium text-slate-700"
                            }`}
                          >
                            {st.stopName}
                          </span>
                          <span className="shrink-0 font-mono text-[9px] font-semibold text-slate-400">
                            {st.stopCode}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                            isFirst && st.etaSec <= 25
                              ? "text-emerald-700"
                              : "text-slate-600"
                          }`}
                        >
                          {formatMinLabel(st.etaSec)}
                        </span>
                      </button>
                    </li>
                  );
                })}
          </ol>
        )}

        {hiddenCount > 0 && (
          <div className="mt-1 pl-6 text-[11px] font-medium text-slate-400">
            mais {hiddenCount}{" "}
            {isMetro
              ? hiddenCount === 1
                ? "estação"
                : "estações"
              : hiddenCount === 1
                ? "paragem"
                : "paragens"}{" "}
            até {headsign}
          </div>
        )}
      </div>
    </div>
  );
}
