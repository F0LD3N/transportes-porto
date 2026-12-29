"use client";

import { LocateFixed, Gauge } from "lucide-react";
import type { SpeedMultiplier } from "@/types/metro";

interface MapControlsProps {
  speedMultiplier: SpeedMultiplier;
  onChangeSpeed: (speed: SpeedMultiplier) => void;
  onCenterPorto: () => void;
  isSheetOpen: boolean;
}

const SPEEDS: SpeedMultiplier[] = [1, 5, 10];

export default function MapControls({
  speedMultiplier,
  onChangeSpeed,
  onCenterPorto,
  isSheetOpen,
}: MapControlsProps) {
  return (
    <div
      className={`fixed right-3 z-20 flex flex-col items-end gap-2 transition-opacity duration-200 md:right-4 md:bottom-5 ${
        isSheetOpen
          ? "pointer-events-none opacity-0 md:pointer-events-auto md:opacity-100"
          : "opacity-100"
      }`}
      style={{
        bottom: "max(1.25rem, calc(env(safe-area-inset-bottom) + 0.75rem))",
      }}
    >
      {/* Speed Control */}
      <div
        className="flex items-center gap-1 rounded-2xl border border-white/10 bg-zinc-950/82 p-1 shadow-xl backdrop-blur-xl"
        role="group"
        aria-label="Velocidade da simulação"
      >
        <Gauge className="ml-1.5 mr-0.5 h-3.5 w-3.5 text-zinc-400" />
        {SPEEDS.map((speed) => {
          const active = speedMultiplier === speed;
          return (
            <button
              key={speed}
              type="button"
              onClick={() => onChangeSpeed(speed)}
              aria-pressed={active}
              className={`h-8 min-w-[2.25rem] rounded-xl px-2 text-xs font-semibold tabular-nums transition-all active:scale-95 ${
                active
                  ? "bg-sky-500 text-zinc-950 shadow-sm"
                  : "text-zinc-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              {speed}x
            </button>
          );
        })}
      </div>

      {/* Center on Porto */}
      <button
        type="button"
        onClick={onCenterPorto}
        title="Centrar no Porto"
        className="flex h-10 items-center gap-2 rounded-2xl border border-white/10 bg-zinc-950/82 px-3.5 text-xs font-semibold text-zinc-100 shadow-xl backdrop-blur-xl transition-all hover:bg-zinc-900 active:scale-95"
      >
        <LocateFixed className="h-4 w-4 text-sky-400" />
        <span className="hidden sm:inline">Centrar no Porto</span>
      </button>
    </div>
  );
}
