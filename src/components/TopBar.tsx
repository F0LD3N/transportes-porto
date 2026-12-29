"use client";

import { useMemo, useRef, useState } from "react";
import { Search, TrainFront, X } from "lucide-react";
import {
  formatClock,
  lines,
  normalizeSearchText,
  stations,
} from "@/lib/metro-engine";
import type { LineId, Station } from "@/types/metro";

interface TopBarProps {
  simClockSec: number | null;
  activeTrainCount: number;
  visibleLines: Set<LineId>;
  onToggleLine: (lineId: LineId) => void;
  onResetLines: () => void;
  onPickStation: (station: Station) => void;
}

export default function TopBar({
  simClockSec,
  activeTrainCount,
  visibleLines,
  onToggleLine,
  onResetLines,
  onPickStation,
}: TopBarProps) {
  const [query, setQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allVisible = visibleLines.size === lines.length;

  const matches = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return [];
    return stations
      .filter(
        (s) =>
          normalizeSearchText(s.name).includes(q) ||
          (s.municipality && normalizeSearchText(s.municipality).includes(q))
      )
      .slice(0, 8);
  }, [query]);

  const handleSelect = (station: Station) => {
    onPickStation(station);
    setQuery("");
    setIsSearchFocused(false);
    inputRef.current?.blur();
  };

  return (
    <header
      className="pointer-events-none fixed inset-x-0 top-0 z-30 flex flex-col gap-2 px-3 md:px-4"
      style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
    >
      {/* Top row: compact title card + search */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        {/* Title & Live Status */}
        <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-zinc-950/78 px-3.5 py-2 shadow-xl backdrop-blur-xl md:justify-start">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400 ring-1 ring-sky-400/30">
              <TrainFront className="h-4.5 w-4.5" />
            </div>
            <div className="leading-tight">
              <h1 className="text-sm font-semibold tracking-tight text-white sm:text-base">
                Metro do Porto{" "}
                <span className="font-normal text-sky-400">— Live</span>
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                <span>Simulação dinâmica</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 pl-2 md:ml-2 md:border-l md:border-white/10 md:pl-3">
            <span className="hidden rounded-full bg-white/8 px-2 py-0.5 text-[11px] font-medium text-zinc-200 sm:inline-flex">
              {activeTrainCount} metros
            </span>
            <span className="rounded-lg bg-zinc-900/90 px-2 py-1 font-mono text-xs font-semibold tabular-nums text-zinc-100 ring-1 ring-white/10">
              {simClockSec !== null ? formatClock(simClockSec) : "--:--:--"}
            </span>
          </div>
        </div>

        {/* Station Search (text-base = 16px prevents iOS auto-zoom) */}
        <div className="pointer-events-auto relative w-full md:w-80">
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-zinc-950/78 px-3 shadow-xl backdrop-blur-xl transition-colors focus-within:border-sky-400/50">
            <Search className="h-4 w-4 shrink-0 text-zinc-400" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setTimeout(() => setIsSearchFocused(false), 160)}
              placeholder="Procurar estação..."
              aria-label="Procurar estação"
              className="h-10 w-full bg-transparent text-base text-zinc-100 placeholder:text-zinc-500 focus:outline-none md:text-sm"
            />
            {query && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                aria-label="Limpar pesquisa"
                className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {isSearchFocused && query.trim().length > 0 && (
            <div className="absolute inset-x-0 top-[calc(100%+0.375rem)] z-40 overflow-hidden rounded-2xl border border-white/10 bg-zinc-950/95 shadow-2xl backdrop-blur-xl">
              {matches.length === 0 ? (
                <div className="px-4 py-3 text-sm text-zinc-400">
                  Nenhuma estação encontrada.
                </div>
              ) : (
                <ul className="max-h-64 divide-y divide-white/5 overflow-y-auto">
                  {matches.map((station) => (
                    <li key={station.id}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelect(station)}
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-white/8 active:bg-white/12"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-white">
                            {station.name}
                          </div>
                          {station.municipality && (
                            <div className="truncate text-[11px] text-zinc-400">
                              {station.municipality}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {station.lines.map((lid) => {
                            const line = lines.find((l) => l.id === lid);
                            return (
                              <span
                                key={lid}
                                className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold"
                                style={{
                                  backgroundColor: line?.color ?? "#52525b",
                                  color: line?.textColor ?? "#FFFFFF",
                                }}
                              >
                                {lid}
                              </span>
                            );
                          })}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Line filter pills (horizontal scroll on mobile, >= 40px height) */}
      <div className="pointer-events-auto no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        {!allVisible && (
          <button
            type="button"
            onClick={onResetLines}
            className="flex h-10 shrink-0 items-center rounded-full border border-white/15 bg-zinc-900/90 px-3.5 text-xs font-semibold text-zinc-200 shadow-lg backdrop-blur-xl transition-all hover:bg-zinc-800 active:scale-95"
          >
            Todas
          </button>
        )}
        {lines.map((line) => {
          const isActive = visibleLines.has(line.id);
          return (
            <button
              key={line.id}
              type="button"
              onClick={() => onToggleLine(line.id)}
              aria-pressed={isActive}
              className={`flex h-10 shrink-0 items-center gap-2 rounded-full border px-3 shadow-lg backdrop-blur-xl transition-all active:scale-95 ${
                isActive
                  ? "border-white/25 bg-zinc-950/85 text-white"
                  : "border-white/8 bg-zinc-950/50 text-zinc-500 opacity-70 hover:opacity-100"
              }`}
            >
              <span
                className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold shadow-inner"
                style={{
                  backgroundColor: isActive ? line.color : "#3f3f46",
                  color: isActive ? line.textColor : "#a1a1aa",
                }}
              >
                {line.shortName}
              </span>
              <span className="text-xs font-medium whitespace-nowrap">
                {line.name.replace("Linha ", "")}
              </span>
            </button>
          );
        })}
      </div>
    </header>
  );
}
