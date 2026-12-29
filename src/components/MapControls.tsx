"use client";

import { LocateFixed } from "lucide-react";

interface MapControlsProps {
  onCenterPorto: () => void;
  isSheetOpen: boolean;
}

export default function MapControls({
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
