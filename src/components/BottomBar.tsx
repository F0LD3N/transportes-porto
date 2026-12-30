"use client";

import { useEffect, useState } from "react";
import { Box, Heart, Info, Loader2, LocateFixed, Moon, Navigation, Route, Sun } from "lucide-react";
import { formatClockShort, isMetroServiceOpen } from "@/lib/time";
import type { BusDataSource, TransitMode } from "@/types/bus";

interface BottomBarProps {
  mode: TransitMode;
  theme: "light" | "dark";
  stcpSource: BusDataSource;
  stcpLastLiveMs: number;
  stcpApiFailed: boolean;
  stcpHasActiveSelection: boolean;
  unirLineCount: number;
  unirSource: BusDataSource;
  unirLastLiveMs: number;
  unirApiFailed: boolean;
  unirHasActiveSelection: boolean;
  simClockSec: number | null;
  is3D: boolean;
  locating: boolean;
  onFindNearest: () => void;
  onToggle3D: () => void;
  onToggleTheme: () => void;
  onCenterPorto: () => void;
  visitCount: number | null;
  onOpenAbout: () => void;
  onOpenPlanner: () => void;
  isSheetOpen: boolean;
}

export default function BottomBar({
  mode,
  theme,
  stcpSource,
  stcpLastLiveMs,
  stcpApiFailed,
  stcpHasActiveSelection,
  unirLineCount,
  unirSource,
  unirLastLiveMs,
  unirApiFailed,
  unirHasActiveSelection,
  simClockSec,
  is3D,
  locating,
  onFindNearest,
  onToggle3D,
  onToggleTheme,
  onCenterPorto,
  visitCount,
  onOpenAbout,
  onOpenPlanner,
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

  const unirAgeSec =
    nowMs !== null && unirLastLiveMs > 0
      ? Math.max(0, Math.floor((nowMs - unirLastLiveMs) / 1000))
      : null;

  const isMetroOpen =
    simClockSec !== null ? isMetroServiceOpen(simClockSec) : true;

  const isStcpStale =
    mode === "stcp" &&
    stcpHasActiveSelection &&
    stcpLastLiveMs > 0 &&
    ((stcpAgeSec !== null && stcpAgeSec > 45) || stcpApiFailed);

  const isStcpLiveFresh =
    mode === "stcp" &&
    stcpHasActiveSelection &&
    stcpSource === "live_gps" &&
    stcpLastLiveMs > 0 &&
    !isStcpStale;

  const isUnirStale =
    mode === "unir" &&
    unirHasActiveSelection &&
    unirLastLiveMs > 0 &&
    ((unirAgeSec !== null && unirAgeSec > 45) || unirApiFailed);

  const isUnirLiveFresh =
    mode === "unir" &&
    unirHasActiveSelection &&
    unirSource === "live_gps" &&
    unirLastLiveMs > 0 &&
    !isUnirStale;

  const isUnirFeedAvailable =
    mode === "unir" &&
    !unirHasActiveSelection &&
    unirLastLiveMs > 0 &&
    !unirApiFailed &&
    (unirAgeSec === null || unirAgeSec <= 60);

  const dotClass =
    mode === "metro"
      ? isMetroOpen
        ? "bg-sky-500"
        : "bg-slate-400"
      : mode === "cp"
        ? "bg-[#006A4E]"
        : mode === "unir"
        ? unirLineCount === 0
          ? "bg-slate-400"
          : isUnirStale
            ? "bg-amber-500"
            : isUnirLiveFresh
              ? "animate-pulse bg-[#009B77]"
              : isUnirFeedAvailable
                ? "bg-[#009B77]"
                : unirHasActiveSelection
                  ? "bg-sky-500"
                  : "bg-slate-400"
        : !stcpHasActiveSelection
          ? "bg-slate-400"
          : isStcpStale
            ? "bg-amber-500"
            : isStcpLiveFresh
              ? "animate-pulse bg-emerald-500"
              : "bg-sky-500";

  const statusTextClass =
    isStcpStale || isUnirStale
      ? "text-amber-700 dark:text-amber-400"
      : "text-slate-500 dark:text-slate-400";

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
      <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-black/8 bg-white/92 p-1 shadow-xl shadow-slate-900/10 backdrop-blur-xl sm:gap-2 sm:p-1.5 dark:border-white/10 dark:bg-slate-900/90 dark:shadow-black/40">
        <button
          type="button"
          onClick={onFindNearest}
          disabled={locating}
          title={
            mode === "metro" || mode === "cp"
              ? "Estação mais próxima"
              : "Paragem mais próxima"
          }
          className="flex h-9 items-center gap-1.5 rounded-full bg-slate-900 px-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95 disabled:opacity-70 sm:px-3 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
        >
          {locating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400 dark:text-sky-600" />
          ) : (
            <Navigation className="h-3.5 w-3.5 text-sky-400 dark:text-sky-600" />
          )}
          <span className="hidden whitespace-nowrap sm:inline">
            {mode === "metro" || mode === "cp"
              ? "Estação mais próxima"
              : "Paragem mais próxima"}
          </span>
        </button>

        <button
          type="button"
          onClick={onCenterPorto}
          title="Centrar no Porto"
          aria-label="Centrar no Porto"
          className="flex h-9 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 text-xs font-semibold text-slate-800 ring-1 ring-slate-200 transition-all hover:bg-slate-200 active:scale-95 sm:px-3 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-700"
        >
          <LocateFixed className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span className="hidden whitespace-nowrap md:inline">
            Centrar no Porto
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenPlanner}
          title="Planeador A → B"
          aria-label="Abrir planeador de viagem"
          className="flex h-9 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 text-xs font-semibold text-slate-800 ring-1 ring-slate-200 transition-all hover:bg-slate-200 active:scale-95 sm:px-3 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-700"
        >
          <Route className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span className="hidden whitespace-nowrap sm:inline">Rotas</span>
        </button>

        <span className="px-1 font-mono text-[13px] font-bold tabular-nums text-slate-900 sm:text-sm dark:text-slate-100">
          {simClockSec !== null ? formatClockShort(simClockSec) : "--:--"}
        </span>

        {/* Transparent data source & freshness indicator */}
        <div
          className={`hidden items-center gap-1.5 border-l border-slate-200 pl-2.5 text-[11px] font-medium sm:flex dark:border-slate-700 ${statusTextClass}`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
          <span className="whitespace-nowrap tabular-nums">
            {mode === "metro" ? (
              isMetroOpen ? (
                <>
                  <span className="hidden xl:inline">
                    Por horário · Metro do Porto
                  </span>
                  <span className="xl:hidden">Por horário</span>
                </>
              ) : (
                "Serviço encerrado (06:00–01:00)"
              )
            ) : mode === "cp" ? (
              <>
                <span className="hidden xl:inline">
                  Por horário · CP Urbanos do Porto
                </span>
                <span className="xl:hidden">Por horário · CP</span>
              </>
            ) : mode === "unir" ? (
              unirLineCount === 0 ? (
                "UNIR · Aguarda GTFS"
              ) : !unirHasActiveSelection ? (
                isUnirFeedAvailable ? (
                  <>
                    <span className="hidden lg:inline">
                      UNIR · GPS ao vivo disponível
                    </span>
                    <span className="lg:hidden">UNIR · Mapa limpo</span>
                  </>
                ) : (
                  "UNIR · Mapa limpo"
                )
              ) : isUnirStale ? (
                <>
                  <span className="hidden lg:inline">
                    {`Sem sinal há ${unirAgeSec ?? 0}s — a usar horário`}
                  </span>
                  <span className="lg:hidden">
                    {`Sem sinal há ${unirAgeSec ?? 0}s`}
                  </span>
                </>
              ) : isUnirLiveFresh ? (
                <>
                  <span className="hidden lg:inline">
                    {`GPS ao vivo · Atualizado há ${unirAgeSec ?? 0}s`}
                  </span>
                  <span className="lg:hidden">
                    {`GPS · há ${unirAgeSec ?? 0}s`}
                  </span>
                </>
              ) : (
                "Por horário · UNIR"
              )
            ) : !stcpHasActiveSelection ? (
              "STCP · Mapa limpo"
            ) : isStcpStale ? (
              <>
                <span className="hidden lg:inline">
                  {`Sem sinal há ${stcpAgeSec ?? 0}s — a usar horário`}
                </span>
                <span className="lg:hidden">
                  {`Sem sinal há ${stcpAgeSec ?? 0}s`}
                </span>
              </>
            ) : isStcpLiveFresh ? (
              <>
                <span className="hidden lg:inline">
                  {`GPS ao vivo · Atualizado há ${stcpAgeSec ?? 0}s`}
                </span>
                <span className="lg:hidden">
                  {`GPS · há ${stcpAgeSec ?? 0}s`}
                </span>
              </>
            ) : (
              "Por horário · STCP"
            )}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenAbout}
          title="Sobre esta app"
          aria-label="Sobre esta app"
          className="flex h-9 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 transition-all hover:bg-slate-200 active:scale-95 sm:px-3 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-700"
        >
          <Info className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span className="hidden whitespace-nowrap sm:inline">Sobre</span>
          {visitCount !== null && (
            <span className="hidden items-center gap-1 border-l border-slate-300/80 pl-2 text-[11px] font-medium text-rose-600 tabular-nums lg:inline-flex dark:border-slate-600 dark:text-rose-400">
              <Heart className="h-3 w-3 fill-rose-500 text-rose-500" />
              {visitCount.toLocaleString("pt-PT")} visitantes &lt;3
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === "dark" ? "Mudar para modo claro" : "Mudar para modo escuro"}
          aria-label={theme === "dark" ? "Mudar para modo claro" : "Mudar para modo escuro"}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-700 ring-1 ring-slate-200 transition-all hover:bg-slate-200 active:scale-95 dark:bg-slate-800 dark:text-amber-300 dark:ring-slate-700 dark:hover:bg-slate-700"
        >
          {theme === "dark" ? (
            <Sun className="h-4 w-4" />
          ) : (
            <Moon className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggle3D}
          aria-pressed={is3D}
          title={is3D ? "Mudar para vista 2D" : "Mudar para vista 3D"}
          className={`flex h-9 items-center gap-1 rounded-full px-3 text-xs font-bold transition-all active:scale-95 ${
            is3D
              ? "bg-sky-50 text-sky-700 ring-1 ring-sky-200 hover:bg-sky-100 dark:bg-sky-950/70 dark:text-sky-300 dark:ring-sky-800 dark:hover:bg-sky-900/70"
              : "bg-slate-100 text-slate-700 ring-1 ring-slate-200 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-700"
          }`}
        >
          <Box className="h-3.5 w-3.5" />
          <span>{is3D ? "3D" : "2D"}</span>
        </button>
      </div>
    </div>
  );
}
