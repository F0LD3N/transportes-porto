"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { lines, normalizeSearchText, stations } from "@/lib/metro-engine";
import type { LineId, MetroLine, Station } from "@/types/metro";

interface SidebarProps {
  activeTrainCount: number;
  lineCounts: Record<LineId, number>;
  visibleLines: Set<LineId>;
  onToggleLine: (lineId: LineId) => void;
  onResetLines: () => void;
  onPickStation: (station: Station) => void;
}

export default function Sidebar({
  activeTrainCount,
  lineCounts,
  visibleLines,
  onToggleLine,
  onResetLines,
  onPickStation,
}: SidebarProps) {
  const [query, setQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allVisible = visibleLines.size === lines.length;

  const searchResults = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return { matchingLines: [] as MetroLine[], matchingStations: [] as Station[] };

    const matchingLines = lines.filter(
      (l) =>
        normalizeSearchText(l.name).includes(q) ||
        normalizeSearchText(l.shortName) === q ||
        normalizeSearchText(`linha ${l.shortName}`).includes(q) ||
        normalizeSearchText(l.terminals[0]).includes(q) ||
        normalizeSearchText(l.terminals[1]).includes(q)
    );

    const matchingStations = stations
      .filter(
        (s) =>
          normalizeSearchText(s.name).includes(q) ||
          (s.municipality && normalizeSearchText(s.municipality).includes(q))
      )
      .slice(0, 7);

    return { matchingLines, matchingStations };
  }, [query]);

  const handleSelectStation = (station: Station) => {
    onPickStation(station);
    setQuery("");
    setIsSearchFocused(false);
    setMobileOpen(false);
    inputRef.current?.blur();
  };

  const handleSelectLineFromSearch = (lineId: LineId) => {
    onToggleLine(lineId);
    setQuery("");
    setIsSearchFocused(false);
    setMobileOpen(false);
    inputRef.current?.blur();
  };

  const hasQuery = query.trim().length > 0;
  const noResults =
    searchResults.matchingLines.length === 0 &&
    searchResults.matchingStations.length === 0;

  return (
    <aside
      className="pointer-events-none fixed inset-x-3 top-0 z-30 md:inset-x-auto md:top-4 md:left-4 md:w-[336px]"
      style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
    >
      <div className="pointer-events-auto flex max-h-[calc(100dvh-6.25rem)] flex-col overflow-hidden rounded-2xl border border-black/6 bg-white/86 shadow-xl shadow-slate-900/8 backdrop-blur-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2.5 px-3.5 py-3">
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
                  {activeTrainCount} metros a circular
                </span>
              </div>
            </div>
          </div>

          {/* Mobile expand/collapse toggle */}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Recolher linhas" : "Abrir pesquisa e linhas"}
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

        {/* Body: always visible on desktop, collapsible on mobile */}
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
                placeholder="Estação ou linha..."
                aria-label="Pesquisar estação ou linha"
                className="h-9.5 w-full bg-transparent text-base text-slate-900 placeholder:text-slate-400 focus:outline-none md:text-sm"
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
                ) : (
                  <div className="divide-y divide-slate-100">
                    {searchResults.matchingLines.map((line) => (
                      <button
                        key={`line-${line.id}`}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectLineFromSearch(line.id)}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-slate-50"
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

                    {searchResults.matchingStations.map((station) => (
                      <button
                        key={station.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectStation(station)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-slate-50"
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
                )}
              </div>
            )}
          </div>

          {/* Lines List Header */}
          <div className="flex items-center justify-between px-3.5 pb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Linhas da rede
            </span>
            {!allVisible && (
              <button
                type="button"
                onClick={onResetLines}
                className="text-[11px] font-semibold text-sky-600 hover:text-sky-700 hover:underline"
              >
                Mostrar todas
              </button>
            )}
          </div>

          {/* Vertical list of Lines A–F */}
          <div className="flex flex-col gap-1 overflow-y-auto px-2.5 pb-3">
            {lines.map((line) => {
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
                      ? "bg-white/80 shadow-xs ring-1 ring-black/6 hover:bg-white"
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
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                      isActive
                        ? "bg-slate-100 text-slate-700"
                        : "bg-slate-100/60 text-slate-400"
                    }`}
                  >
                    {count}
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
