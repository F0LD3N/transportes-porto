"use client";

import { useEffect, useState } from "react";
import { Box, Loader2, LocateFixed, Navigation } from "lucide-react";
import { formatClockShort } from "@/lib/metro-engine";
import type { StcpDataSource, TransitMode } from "@/types/stcp";

interface BottomBarProps {
  mode: TransitMode;
  stcpSource: StcpDataSource;
  stcpLastLiveMs: number;
  stcpApiFailed: boolean;
  metroLastTickMs: number;
  simClockSec: number | null;
  is3D: boolean;
  locating: boolean;
  onFindNearest: () => void;
  onToggle3D: () => void;
  onCenterPorto: () => void;
  isSheetOpen: boolean;
}

export default function BottomBar({
  mode,
  stcpSource,
  stcpLastLiveMs,
  stcpApiFailed,
  metroLastTickMs,
  simClockSec,
  is3D,
  locating,
  onFindNearest,
  onToggle3D,
  onCenterPorto,
  isSheetOpen,
}: BottomBarProps) {
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setNowMs(Date.now()));
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(interval);
    };
  }, []);

  const stcpAgeSec =
    nowMs !== null && stcpLastLiveMs > 0
      ? Math.max(0, Math.floor((nowMs - stcpLastLiveMs) / 1000))
      : null;

  const metroAgeSec =
    nowMs !== null && metroLastTickMs > 0
      ? Math.max(0, Math.floor((nowMs - metroLastTickMs) / 1000))
      : null;

  const isStcpStale =
    mode === "stcp" &&
    stcpLastLiveMs > 0 &&
    ((stcpAgeSec !== null && stcpAgeSec > 45) || stcpApiFailed);

  const isStcpLiveFresh =
    mode === "stcp" &&
    stcpSource === "live_gps" &&
    stcpLastLiveMs > 0 &&
    !isStcpStale;

  const dotClass =
    mode === "metro"
      ? "animate-pulse bg-emerald-500"
      : isStcpStale
        ? "bg-amber-500"
        : isStcpLiveFresh
          ? "animate-pulse bg-emerald-500"
          : "bg-sky-500";

  const statusTextClass = isStcpStale ? "text-amber-700" : "text-slate-500";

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
      <div className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-black/8 bg-white/92 p-1.5 shadow-xl shadow-slate-900/10 backdrop-blur-xl sm:gap-2.5">
        <button
          type="button"
          onClick={onFindNearest}
          disabled={locating}
          title={
            mode === "metro" ? "Estação mais próxima" : "Paragem mais próxima"
          }
          className="flex h-9 items-center gap-1.5 rounded-full bg-slate-900 px-3 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95 disabled:opacity-70"
        >
          {locating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
          ) : (
            <Navigation className="h-3.5 w-3.5 text-sky-400" />
          )}
          <span className="hidden whitespace-nowrap sm:inline">
            {mode === "metro" ? "Estação mais próxima" : "Paragem mais próxima"}
          </span>
        </button>

        <button
          type="button"
          onClick={onCenterPorto}
          title="Centrar no Porto"
          aria-label="Centrar no Porto"
          className="flex h-9 items-center gap-1.5 rounded-full bg-slate-100 px-3 text-xs font-semibold text-slate-800 ring-1 ring-slate-200 transition-all hover:bg-slate-200 active:scale-95"
        >
          <LocateFixed className="h-3.5 w-3.5 text-sky-600" />
          <span className="hidden whitespace-nowrap md:inline">
            Centrar no Porto
          </span>
        </button>

        <span className="px-1 font-mono text-sm font-bold tabular-nums text-slate-900">
          {simClockSec !== null ? formatClockShort(simClockSec) : "--:--"}
        </span>

        {/* Data source & freshness status indicator */}
        <div
          className={`hidden items-center gap-1.5 border-l border-slate-200 pl-2.5 text-[11px] font-medium sm:flex ${statusTextClass}`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
          <span className="whitespace-nowrap tabular-nums">
            {mode === "metro" ? (
              <>
                <span className="hidden xl:inline">
                  {metroAgeSec !== null
                    ? `Metro · Em tempo real · Atualizado há ${metroAgeSec}s`
                    : "Metro · Em tempo real"}
                </span>
                <span className="xl:hidden">
                  {metroAgeSec !== null
                    ? `Atualizado há ${metroAgeSec}s`
                    : "Tempo real"}
                </span>
              </>
            ) : isStcpStale ? (
              <>
                <span className="hidden lg:inline">
                  {`Sem atualização há ${stcpAgeSec ?? 0}s — a usar estimativa`}
                </span>
                <span className="lg:hidden">
                  {`Sem sinal há ${stcpAgeSec ?? 0}s`}
                </span>
              </>
            ) : isStcpLiveFresh ? (
              <>
                <span className="hidden lg:inline">
                  {`Ao vivo (GPS) · Atualizado há ${stcpAgeSec ?? 0}s`}
                </span>
                <span className="lg:hidden">
                  {`GPS · há ${stcpAgeSec ?? 0}s`}
                </span>
              </>
            ) : (
              "Simulação por horário · STCP"
            )}
          </span>
        </div>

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
