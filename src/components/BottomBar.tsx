"use client";

import { Box, LocateFixed } from "lucide-react";
import { formatClockShort } from "@/lib/metro-engine";

interface BottomBarProps {
  simClockSec: number | null;
  is3D: boolean;
  onToggle3D: () => void;
  onCenterPorto: () => void;
  isSheetOpen: boolean;
}

export default function BottomBar({
  simClockSec,
  is3D,
  onToggle3D,
  onCenterPorto,
  isSheetOpen,
}: BottomBarProps) {
  return (
    <div
      className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center px-3 transition-opacity duration-200 ${
        isSheetOpen
          ? "opacity-0 md:pointer-events-none md:opacity-100"
          : "opacity-100"
      }`}
      style={{
        bottom: "max(1rem, env(safe-area-inset-bottom))",
      }}
    >
      <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-black/8 bg-white/92 p-1.5 shadow-xl shadow-slate-900/10 backdrop-blur-xl sm:gap-3">
        {/* Dark primary button: Centrar no Porto */}
        <button
          type="button"
          onClick={onCenterPorto}
          title="Centrar no Porto"
          className="flex h-9 items-center gap-1.5 rounded-full bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95"
        >
          <LocateFixed className="h-3.5 w-3.5 text-sky-400" />
          <span className="whitespace-nowrap">Centrar no Porto</span>
        </button>

        {/* Live Clock HH:MM */}
        <span className="px-1 font-mono text-sm font-bold tabular-nums text-slate-900">
          {simClockSec !== null ? formatClockShort(simClockSec) : "--:--"}
        </span>

        {/* Subtle green status text */}
        <div className="hidden items-center gap-1.5 border-l border-slate-200 pl-3 text-[11px] font-medium text-slate-500 lg:flex">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          <span className="whitespace-nowrap">
            Simulação em tempo real · Metro do Porto
          </span>
        </div>

        {/* 2D / 3D View Toggle */}
        <button
          type="button"
          onClick={onToggle3D}
          aria-pressed={is3D}
          title={is3D ? "Mudar para vista 2D" : "Mudar para vista 3D"}
          className={`flex h-9 items-center gap-1 rounded-full px-3 text-xs font-bold transition-all active:scale-95 ${
            is3D
              ? "bg-sky-50 text-sky-700 ring-1 ring-sky-200 hover:bg-sky-100"
              : "bg-slate-100 text-slate-700 ring-1 ring-slate-200 hover:bg-slate-200"
          }`}
        >
          <Box className="h-3.5 w-3.5" />
          <span>{is3D ? "3D" : "2D"}</span>
        </button>
      </div>
    </div>
  );
}
