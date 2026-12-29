"use client";

import { MapPin, Navigation, X } from "lucide-react";
import { formatDistance, lineMap } from "@/lib/metro-engine";
import { stcpLineMap } from "@/lib/stcp-engine";
import type { TransitMode } from "@/types/stcp";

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
  onSelect: (candidate: NearbyCandidate) => void;
  onClose: () => void;
}

export default function NearbyModal({
  mode,
  candidates,
  onSelect,
  onClose,
}: NearbyModalProps) {
  if (candidates.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/35 p-3 backdrop-blur-xs sm:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Escolher paragem mais próxima"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border border-black/8 bg-white/96 shadow-2xl backdrop-blur-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-100 text-sky-600">
              <Navigation className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {mode === "metro"
                  ? "Estações próximas"
                  : "Paragens STCP próximas"}
              </h3>
              <p className="text-[11px] text-slate-500">
                Encontrámos várias opções perto de si
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
          {candidates.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 active:bg-slate-100"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                  <span className="truncate text-sm font-semibold text-slate-900">
                    {item.name}
                  </span>
                  {item.code && (
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                      {item.code}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-5">
                  {item.lines.slice(0, 6).map((lid) => {
                    const bg =
                      mode === "metro"
                        ? lineMap.get(lid as "A")?.color ?? "#0072CE"
                        : stcpLineMap.get(lid)?.color ?? "#0072CE";
                    const fg =
                      mode === "metro"
                        ? lineMap.get(lid as "A")?.textColor ?? "#FFFFFF"
                        : stcpLineMap.get(lid)?.textColor ?? "#FFFFFF";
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
              <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-sky-700 ring-1 ring-sky-200">
                {formatDistance(item.distanceM)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
