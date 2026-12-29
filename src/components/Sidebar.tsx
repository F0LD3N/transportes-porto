"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import { Bus, ChevronDown, ChevronUp, Search, TrainFront, X } from "lucide-react";
import { lines, normalizeSearchText, stations } from "@/lib/metro-engine";
import { allStcpStops, stcpLines } from "@/lib/stcp-engine";
import type { LineId, MetroLine, Station } from "@/types/metro";
import type {
  StcpLine,
  StcpStopWithLines,
  TransitMode,
} from "@/types/stcp";

interface SidebarProps {
  mode: TransitMode;
  onChangeMode: (mode: TransitMode) => void;
  activeTrainCount: number;
  lineCounts: Record<LineId, number>;
  visibleLines: Set<LineId>;
  onToggleLine: (lineId: LineId) => void;
  onResetLines: () => void;
  onPickStation: (station: Station) => void;
  activeStcpCount: number;
  stcpLineCounts: Record<string, number>;
  visibleStcpLines: Set<string>;
  onToggleStcpLine: (lineId: string) => void;
  onResetStcpLines: () => void;
  onPickStcpStop: (stop: StcpStopWithLines) => void;
}

export default function Sidebar({
  mode,
  onChangeMode,
  activeTrainCount,
  lineCounts,
  visibleLines,
  onToggleLine,
  onResetLines,
  onPickStation,
  activeStcpCount,
  stcpLineCounts,
  visibleStcpLines,
  onToggleStcpLine,
  onResetStcpLines,
  onPickStcpStop,
}: SidebarProps) {
  const [query, setQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allMetroVisible = visibleLines.size === lines.length;
  const allStcpVisible = visibleStcpLines.size === stcpLines.length;

  const metroSearch = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q || mode !== "metro") {
      return { matchingLines: [] as MetroLine[], matchingStations: [] as Station[] };
    }
    return {
      matchingLines: lines.filter(
        (l) =>
          normalizeSearchText(l.name).includes(q) ||
          normalizeSearchText(l.shortName) === q ||
          normalizeSearchText(`linha ${l.shortName}`).includes(q) ||
          normalizeSearchText(l.terminals[0]).includes(q) ||
          normalizeSearchText(l.terminals[1]).includes(q)
      ),
      matchingStations: stations
        .filter(
          (s) =>
            normalizeSearchText(s.name).includes(q) ||
            (s.municipality && normalizeSearchText(s.municipality).includes(q))
        )
        .slice(0, 7),
    };
  }, [query, mode]);

  const stcpSearch = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q || mode !== "stcp") {
      return { matchingLines: [] as StcpLine[], matchingStops: [] as StcpStopWithLines[] };
    }
    return {
      matchingLines: stcpLines.filter(
        (l) =>
          normalizeSearchText(l.id).includes(q) ||
          normalizeSearchText(l.name).includes(q) ||
          normalizeSearchText(l.terminals[0]).includes(q) ||
          normalizeSearchText(l.terminals[1]).includes(q)
      ),
      matchingStops: allStcpStops
        .filter((s) => normalizeSearchText(s.name).includes(q))
        .slice(0, 7),
    };
  }, [query, mode]);

  const handleClearSearch = () => {
    setQuery("");
    inputRef.current?.focus();
  };

  const hasQuery = query.trim().length > 0;
  const noResults =
    mode === "metro"
      ? metroSearch.matchingLines.length === 0 &&
        metroSearch.matchingStations.length === 0
      : stcpSearch.matchingLines.length === 0 &&
        stcpSearch.matchingStops.length === 0;

  return (
    <aside
      className="pointer-events-none fixed inset-x-3 top-0 z-30 md:inset-x-auto md:top-4 md:left-4 md:w-[336px]"
      style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
    >
      <div className="pointer-events-auto flex max-h-[calc(100dvh-6.25rem)] flex-col overflow-hidden rounded-2xl border border-black/6 bg-white/88 shadow-xl shadow-slate-900/8 backdrop-blur-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2.5 px-3.5 pt-3 pb-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Image
              src="/metroportologo.svg"
              alt="Metro do Porto"
              width={34}
              height={34}
              unoptimized
              className="h-8.5 w-8.5 shrink-0 rounded-lg"
            />
            <div className="min-w-0 leading-tight">
              <h1 className="truncate text-[15px] font-bold tracking-tight text-slate-900">
                Metro do Porto{" "}
                <span className="font-medium text-sky-600">— Live</span>
              </h1>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-70" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                <span className="tabular-nums">
                  {mode === "metro"
                    ? `${activeTrainCount} metros a circular`
                    : `${activeStcpCount} autocarros ativos`}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Recolher painel" : "Abrir pesquisa e linhas"}
            className="flex h-9 items-center gap-1 rounded-xl border border-black/8 bg-slate-100/90 px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200/80 md:hidden"
          >
            <span>{mobileOpen ? "Fechar" : "Linhas"}</span>
            {mobileOpen ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Mode Segmented Control: Metro | STCP (always visible on mobile & desktop) */}
        <div className="px-3.5 pb-2.5">
          <div
            className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100/95 p-1 ring-1 ring-black/5"
            role="tablist"
            aria-label="Modo de transporte"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "metro"}
              onClick={() => {
                onChangeMode("metro");
                setQuery("");
              }}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-all ${
                mode === "metro"
                  ? "bg-white text-slate-900 shadow-sm ring-1 ring-black/6"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <TrainFront className="h-3.5 w-3.5 text-sky-600" />
              <span>Metro</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "stcp"}
              onClick={() => {
                onChangeMode("stcp");
                setQuery("");
              }}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-all ${
                mode === "stcp"
                  ? "bg-white text-slate-900 shadow-sm ring-1 ring-black/6"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Bus className="h-3.5 w-3.5 text-sky-600" />
              <span>STCP</span>
            </button>
          </div>
        </div>

        {/* Mobile quick horizontal line chips when collapsed */}
        {!mobileOpen && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-black/5 px-3 py-2 md:hidden">
            {mode === "metro"
              ? lines.map((line) => {
                  const active = visibleLines.has(line.id);
                  return (
                    <button
                      key={line.id}
                      type="button"
                      onClick={() => onToggleLine(line.id)}
                      className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold transition-all active:scale-95 ${
                        active
                          ? "bg-white text-slate-900 shadow-xs ring-1 ring-black/10"
                          : "bg-slate-100/70 text-slate-400 opacity-65"
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{
                          backgroundColor: active ? line.color : "#94a3b8",
                        }}
                      />
                      <span>{line.shortName}</span>
                    </button>
                  );
                })
              : stcpLines.map((line) => {
                  const active = visibleStcpLines.has(line.id);
                  return (
                    <button
                      key={line.id}
                      type="button"
                      onClick={() => onToggleStcpLine(line.id)}
                      className={`flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-bold transition-all active:scale-95 ${
                        active
                          ? "text-white shadow-xs"
                          : "bg-slate-100/80 text-slate-400 opacity-70"
                      }`}
                      style={
                        active ? { backgroundColor: line.color } : undefined
                      }
                    >
                      <span>{line.id}</span>
                    </button>
                  );
                })}
          </div>
        )}

        {/* Body: always visible on desktop, expandable on mobile */}
        <div
          className={`flex-col overflow-hidden border-t border-black/5 ${
            mobileOpen ? "flex" : "hidden md:flex"
          }`}
        >
          {/* Search Bar */}
          <div className="relative px-3.5 pt-3 pb-2.5">
            <div className="flex items-center gap-2 rounded-xl border border-black/8 bg-slate-100/85 px-3 transition-colors focus-within:border-sky-500/60 focus-within:bg-white">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => setTimeout(() => setIsSearchFocused(false), 160)}
                placeholder={
                  mode === "metro"
                    ? "Estação ou linha..."
                    : "Linha STCP ou paragem..."
                }
                aria-label={
                  mode === "metro"
                    ? "Pesquisar estação ou linha"
                    : "Pesquisar linha STCP ou paragem"
                }
                className="h-9.5 w-full bg-transparent text-base text-slate-900 placeholder:text-slate-400 focus:outline-none md:text-sm"
              />
              {query && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleClearSearch}
                  aria-label="Limpar pesquisa"
                  className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {isSearchFocused && hasQuery && (
              <div className="mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-black/8 bg-white shadow-xl">
                {noResults ? (
                  <div className="px-3.5 py-3 text-xs text-slate-500">
                    Nenhum resultado encontrado.
                  </div>
                ) : mode === "metro" ? (
                  <div className="divide-y divide-slate-100">
                    {metroSearch.matchingLines.map((line) => (
                      <button
                        key={`ml-${line.id}`}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onToggleLine(line.id);
                          setQuery("");
                          setIsSearchFocused(false);
                          setMobileOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-50"
                      >
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold"
                          style={{
                            backgroundColor: line.color,
                            color: line.textColor,
                          }}
                        >
                          {line.shortName}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900">
                            {line.name}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {line.terminals[0]} – {line.terminals[1]}
                          </div>
                        </div>
                      </button>
                    ))}
                    {metroSearch.matchingStations.map((station) => (
                      <button
                        key={station.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onPickStation(station);
                          setQuery("");
                          setIsSearchFocused(false);
                          setMobileOpen(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-900">
                            {station.name}
                          </div>
                          {station.municipality && (
                            <div className="truncate text-[11px] text-slate-500">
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
                                className="flex h-4.5 w-4.5 items-center justify-center rounded-full text-[9px] font-bold"
                                style={{
                                  backgroundColor: line?.color ?? "#64748b",
                                  color: line?.textColor ?? "#FFFFFF",
                                }}
                              >
                                {lid}
                              </span>
                            );
                          })}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {stcpSearch.matchingLines.map((line) => (
                      <button
                        key={`sl-${line.id}`}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onToggleStcpLine(line.id);
                          setQuery("");
                          setIsSearchFocused(false);
                          setMobileOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-50"
                      >
                        <span
                          className="flex h-6 shrink-0 items-center justify-center rounded-full px-2 text-xs font-extrabold text-white"
                          style={{ backgroundColor: line.color }}
                        >
                          {line.id}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-900">
                            STCP {line.id}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {line.terminals[0]} – {line.terminals[1]}
                          </div>
                        </div>
                      </button>
                    ))}
                    {stcpSearch.matchingStops.map((stop) => (
                      <button
                        key={stop.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onPickStcpStop(stop);
                          setQuery("");
                          setIsSearchFocused(false);
                          setMobileOpen(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50"
                      >
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {stop.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {stop.lines.map((lid) => {
                            const line = stcpLines.find((l) => l.id === lid);
                            return (
                              <span
                                key={lid}
                                className="rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white"
                                style={{
                                  backgroundColor: line?.color ?? "#0284c7",
                                }}
                              >
                                {lid}
                              </span>
                            );
                          })}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Lines List Header */}
          <div className="flex items-center justify-between px-3.5 pb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {mode === "metro" ? "Linhas da rede" : "Linhas STCP"}
            </span>
            {mode === "metro" && !allMetroVisible && (
              <button
                type="button"
                onClick={onResetLines}
                className="text-[11px] font-semibold text-sky-600 hover:underline"
              >
                Mostrar todas
              </button>
            )}
            {mode === "stcp" && !allStcpVisible && (
              <button
                type="button"
                onClick={onResetStcpLines}
                className="text-[11px] font-semibold text-sky-600 hover:underline"
              >
                Ativar todas
              </button>
            )}
          </div>

          {/* Vertical list */}
          <div className="flex flex-col gap-1 overflow-y-auto px-2.5 pb-3">
            {mode === "metro"
              ? lines.map((line) => {
                  const isActive = visibleLines.has(line.id);
                  const count = lineCounts[line.id] ?? 0;
                  return (
                    <button
                      key={line.id}
                      type="button"
                      onClick={() => onToggleLine(line.id)}
                      aria-pressed={isActive}
                      className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-all active:scale-[0.99] ${
                        isActive
                          ? "bg-white/85 shadow-xs ring-1 ring-black/6 hover:bg-white"
                          : "opacity-45 hover:bg-slate-100/70 hover:opacity-80"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold shadow-xs"
                          style={{
                            backgroundColor: isActive ? line.color : "#94a3b8",
                            color: isActive ? line.textColor : "#FFFFFF",
                          }}
                        >
                          {line.shortName}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-slate-900">
                            {line.name}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {line.terminals[0]} – {line.terminals[1]}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-700">
                        {count}
                      </span>
                    </button>
                  );
                })
              : stcpLines.map((line) => {
                  const isActive = visibleStcpLines.has(line.id);
                  const count = stcpLineCounts[line.id] ?? 0;
                  return (
                    <button
                      key={line.id}
                      type="button"
                      onClick={() => onToggleStcpLine(line.id)}
                      aria-pressed={isActive}
                      className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-all active:scale-[0.99] ${
                        isActive
                          ? "bg-white/85 shadow-xs ring-1 ring-black/6 hover:bg-white"
                          : "opacity-45 hover:bg-slate-100/70 hover:opacity-80"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="flex h-7 shrink-0 items-center justify-center rounded-full px-2 text-xs font-extrabold text-white shadow-xs"
                          style={{
                            backgroundColor: isActive ? line.color : "#94a3b8",
                          }}
                        >
                          {line.id}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-slate-900">
                            Linha {line.id}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {line.terminals[0]} – {line.terminals[1]}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-700">
                        {isActive ? count : "—"}
                      </span>
                    </button>
                  );
                })}
          </div>
        </div>
      </div>
    </aside>
  );
}
