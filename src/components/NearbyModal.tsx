"use client";

import { MapPin, Navigation, X } from "lucide-react";
import { cpLineMap } from "@/lib/cp-engine";
import { formatDistance, lineMap } from "@/lib/metro-engine";
import type { BusLine, TransitMode } from "@/types/bus";
import type { CpLineId } from "@/types/cp";

export interface NearbyCandidate {
  id: string;
  name: string;
  code?: string;
  lines: string[];
  distanceM: number;
  lat: number;
  lng: number;
}

interface NearbyModalProps {
  mode: TransitMode;
  candidates: NearbyCandidate[];
  busLineMap?: Map<string, BusLine>;
  onSelect: (candidate: NearbyCandidate) => void;
  onClose: () => void;
}

export default function NearbyModal({
  mode,
  candidates,
  busLineMap,
  onSelect,
  onClose,
}: NearbyModalProps) {
  if (candidates.length === 0) return null;

  const fallbackColor =
    mode === "cp" ? "#006A4E" : mode === "unir" ? "#009B77" : "#0072CE";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/35 p-3 backdrop-blur-xs sm:items-center dark:bg-black/55"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Escolher paragem mais próxima"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border border-black/8 bg-white/96 shadow-2xl backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/96"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-700/80">
          <div className="flex items-center gap-2">
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                mode === "unir"
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400"
                  : "bg-sky-100 text-sky-600 dark:bg-sky-950/70 dark:text-sky-400"
              }`}
            >
              <Navigation className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {mode === "metro"
                  ? "Estações próximas"
                  : mode === "cp"
                    ? "Estações CP próximas"
                    : mode === "unir"
                      ? "Paragens UNIR próximas"
                      : "Paragens STCP próximas"}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Encontrámos várias opções perto de si
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {candidates.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-slate-800/70 dark:active:bg-slate-800"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <MapPin
                    className={`h-3.5 w-3.5 shrink-0 ${
                      mode === "unir" ? "text-emerald-600" : "text-sky-600"
                    }`}
                  />
                  <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.name}
                  </span>
                  {item.code && (
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                      {item.code}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-5">
                  {item.lines.slice(0, 6).map((lid) => {
                    const bg =
                      mode === "metro"
                        ? lineMap.get(lid as "A")?.color ?? "#0072CE"
                        : mode === "cp"
                          ? cpLineMap.get(lid as CpLineId)?.color ?? "#006A4E"
                          : busLineMap?.get(lid)?.color ?? fallbackColor;
                    const fg =
                      mode === "metro"
                        ? lineMap.get(lid as "A")?.textColor ?? "#FFFFFF"
                        : mode === "cp"
                          ? cpLineMap.get(lid as CpLineId)?.textColor ?? "#FFFFFF"
                          : busLineMap?.get(lid)?.textColor ?? "#FFFFFF";
                    return (
                      <span
                        key={lid}
                        className="rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold"
                        style={{ backgroundColor: bg, color: fg }}
                      >
                        {lid}
                      </span>
                    );
                  })}
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-xs font-bold tabular-nums ring-1 ${
                  mode === "unir"
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800"
                    : "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800"
                }`}
              >
                {formatDistance(item.distanceM)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
