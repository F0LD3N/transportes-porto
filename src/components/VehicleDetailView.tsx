"use client";

import {
  Check,
  ChevronLeft,
  Eye,
  EyeOff,
  Link2,
  Maximize2,
} from "lucide-react";
import { useCopyLink } from "@/hooks/useCopyLink";
import {
  formatDistance,
  getTrainUpcomingStops,
  lineMap,
} from "@/lib/metro-engine";
import type { BusLine, BusVehicle } from "@/types/bus";
import type { ActiveTrain } from "@/types/metro";

interface VehicleDetailViewProps {
  train?: ActiveTrain | null;
  busVehicle?: BusVehicle | null;
  busLineMap?: Map<string, BusLine>;
  getBusUpcomingStops?: (
    vehicle: BusVehicle
  ) => { stopId: string; stopCode: string; stopName: string; etaSec: number }[];
  isFollowing: boolean;
  onToggleFollow: () => void;
  onShowFullLine: () => void;
  onBack: () => void;
  onSelectMetroStation?: (stationId: string) => void;
  onSelectBusStop?: (stopId: string) => void;
}

function formatMinLabel(etaSec: number): string {
  if (etaSec <= 25) return "Agora";
  return `${Math.max(1, Math.round(etaSec / 60))} min`;
}

export default function VehicleDetailView({
  train,
  busVehicle,
  busLineMap,
  getBusUpcomingStops,
  isFollowing,
  onToggleFollow,
  onShowFullLine,
  onBack,
  onSelectMetroStation,
  onSelectBusStop,
}: VehicleDetailViewProps) {
  const { copiedQuery, copyLink } = useCopyLink();

  if (!train && !busVehicle) return null;

  const isMetro = Boolean(train);
  const operator = busVehicle?.operator ?? "stcp";
  const fallbackColor = operator === "unir" ? "#009B77" : "#0072CE";

  const line = train
    ? lineMap.get(train.lineId)
    : busVehicle
      ? busLineMap?.get(busVehicle.lineId)
      : undefined;

  const color = line?.color ?? fallbackColor;
  const textColor = line?.textColor ?? "#FFFFFF";
  const badgeText = train ? train.lineId : (busVehicle?.lineId ?? "");
  const headsign = train ? train.headsign : (busVehicle?.headsign ?? "");
  const isStopped = train
    ? train.status === "stopped"
    : busVehicle?.status === "stopped";
  const fromName = train
    ? train.fromStationName
    : (busVehicle?.fromStopName ?? "");
  const toName = train ? train.toStationName : (busVehicle?.toStopName ?? "");
  const distM = train
    ? train.distanceToNextM
    : (busVehicle?.distanceToNextM ?? 0);
  const pct = Math.round(
    Math.max(
      0,
      Math.min(
        1,
        train ? train.segmentProgress : (busVehicle?.segmentProgress ?? 0)
      )
    ) * 100
  );
  const shareQuery = train
    ? `?mode=metro&line=${encodeURIComponent(train.lineId)}`
    : `?mode=${operator}&line=${encodeURIComponent(busVehicle?.lineId ?? "")}`;
  const isCopied = copiedQuery === shareQuery;

  const upcomingMetro = train ? getTrainUpcomingStops(train) : [];
  const upcomingBus =
    busVehicle && getBusUpcomingStops ? getBusUpcomingStops(busVehicle) : [];

  const totalUpcoming = isMetro ? upcomingMetro.length : upcomingBus.length;
  const visibleCount = 6;
  const hiddenCount = Math.max(0, totalUpcoming - visibleCount);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Fixed Header */}
      <div className="shrink-0 border-b border-black/6 px-3 pt-3 pb-3 dark:border-white/10">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label="Voltar"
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
                    isStopped
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-slate-600 dark:text-slate-300"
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
            onClick={() => copyLink(shareQuery)}
            aria-label={isCopied ? "Link copiado" : "Copiar link"}
            title={isCopied ? "Link copiado!" : "Copiar link"}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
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
        </div>

        {/* Segment Progress Bar */}
        <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/90 p-2.5 dark:border-slate-700/80 dark:bg-slate-800/70">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            <span className="truncate">{fromName}</span>
            <span className="truncate text-right">{toName}</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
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
                ? "bg-slate-900 text-white shadow-sm hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
                : "bg-slate-100 text-slate-800 ring-1 ring-slate-200 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700 dark:hover:bg-slate-700"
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
            className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white text-xs font-bold text-slate-800 ring-1 ring-slate-200 transition-all hover:bg-slate-50 active:scale-95 dark:bg-slate-800/80 dark:text-slate-100 dark:ring-slate-700 dark:hover:bg-slate-700"
          >
            <Maximize2 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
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
          <div className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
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
                          className={`z-10 mt-2.5 rounded-full bg-white dark:bg-slate-900 ${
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
                        className="mb-1 flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <span
                          className={`truncate text-xs ${
                            isFirst
                              ? "font-bold text-slate-900 dark:text-slate-100"
                              : "font-medium text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          {st.stationName}
                        </span>
                        <span
                          className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                            isFirst && st.etaSec <= 25
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-slate-600 dark:text-slate-400"
                          }`}
                        >
                          {formatMinLabel(st.etaSec)}
                        </span>
                      </button>
                    </li>
                  );
                })
              : upcomingBus.slice(0, visibleCount).map((st, idx, arr) => {
                  const isFirst = idx === 0;
                  const isLast = idx === arr.length - 1 && hiddenCount === 0;
                  return (
                    <li key={`${st.stopId}-${idx}`} className="flex">
                      <div className="mr-3 flex flex-col items-center">
                        <span
                          className={`z-10 mt-2.5 rounded-full bg-white dark:bg-slate-900 ${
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
                        onClick={() => onSelectBusStop?.(st.stopId)}
                        className="mb-1 flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`truncate text-xs ${
                              isFirst
                                ? "font-bold text-slate-900 dark:text-slate-100"
                                : "font-medium text-slate-700 dark:text-slate-300"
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
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-slate-600 dark:text-slate-400"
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
