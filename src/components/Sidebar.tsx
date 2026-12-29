"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Search,
  Star,
  X,
} from "lucide-react";
import { lineMap, lines, normalizeSearchText, stations } from "@/lib/metro-engine";
import { allStcpStops, stcpLineMap, stcpLines } from "@/lib/stcp-engine";
import LineThermometer from "@/components/LineThermometer";
import VehicleDetailView from "@/components/VehicleDetailView";
import type { ActiveTrain, LineId, MetroLine, Station } from "@/types/metro";
import {
  DEFAULT_ACTIVE_STCP_LINES,
  STCP_GROUPS,
  type StcpGroupId,
  type StcpLine,
  type StcpStopWithLines,
  type StcpVehicle,
  type TransitMode,
} from "@/types/stcp";

export interface FavoriteEntry {
  id: string;
  mode: TransitMode;
  name: string;
  code?: string;
}

interface SidebarProps {
  mode: TransitMode;
  favorites: FavoriteEntry[];
  onPickFavorite: (fav: FavoriteEntry) => void;
  onChangeMode: (mode: TransitMode) => void;
  activeTrainCount: number;
  activeTrains: ActiveTrain[];
  lineCounts: Record<LineId, number>;
  visibleLines: Set<LineId>;
  focusedMetroLineId: LineId | null;
  onFocusMetroLine: (lineId: LineId) => void;
  onClearFocusedMetroLine: () => void;
  onFitMetroLine: (lineId: LineId) => void;
  onResetLines: () => void;
  onPickStation: (station: Station) => void;
  onSelectMetroStationById: (stationId: string) => void;
  onSelectMetroTrain: (tripId: string) => void;
  activeStcpCount: number;
  activeStcpVehicles: StcpVehicle[];
  stcpLineCounts: Record<string, number>;
  visibleStcpLines: Set<string>;
  selectedStcpLineId: string | null;
  onClearFocusedStcpLine: () => void;
  onFitStcpLine: (lineId: string) => void;
  onSelectStcpGroup: (groupId: StcpGroupId, forceActivate?: boolean) => void;
  onFocusStcpLine: (lineId: string) => void;
  onResetStcpLines: () => void;
  onPickStcpStop: (stop: StcpStopWithLines) => void;
  onPickStcpStopById: (stopId: string) => void;
  onSelectStcpVehicle: (vehicleId: string) => void;
  selectedTrain: ActiveTrain | null;
  selectedStcpVehicle: StcpVehicle | null;
  isFollowing: boolean;
  onToggleFollow: () => void;
  onShowFullLine: () => void;
  onBackFromVehicle: () => void;
}

export default function Sidebar({
  mode,
  favorites,
  onPickFavorite,
  onChangeMode,
  activeTrainCount,
  activeTrains,
  lineCounts,
  visibleLines,
  focusedMetroLineId,
  onFocusMetroLine,
  onClearFocusedMetroLine,
  onFitMetroLine,
  onResetLines,
  onPickStation,
  onSelectMetroStationById,
  onSelectMetroTrain,
  activeStcpCount,
  activeStcpVehicles,
  stcpLineCounts,
  visibleStcpLines,
  selectedStcpLineId,
  onClearFocusedStcpLine,
  onFitStcpLine,
  onSelectStcpGroup,
  onFocusStcpLine,
  onResetStcpLines,
  onPickStcpStop,
  onPickStcpStopById,
  onSelectStcpVehicle,
  selectedTrain,
  selectedStcpVehicle,
  isFollowing,
  onToggleFollow,
  onShowFullLine,
  onBackFromVehicle,
}: SidebarProps) {
  const [query, setQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<StcpGroupId | null>(
    "porto"
  );
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allMetroVisible = visibleLines.size === lines.length;
  const isDefaultStcp =
    visibleStcpLines.size === DEFAULT_ACTIVE_STCP_LINES.length &&
    DEFAULT_ACTIVE_STCP_LINES.every((id) => visibleStcpLines.has(id));

  // Exclusive accordion: opening a group closes the previous one and shows all its lines
  const handleToggleAccordion = (groupId: StcpGroupId) => {
    if (expandedGroup === groupId) {
      setExpandedGroup(null);
      return;
    }
    setExpandedGroup(groupId);
    onSelectStcpGroup(groupId, true);
  };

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
      matchingLines: stcpLines
        .filter(
          (l) =>
            normalizeSearchText(l.id).includes(q) ||
            normalizeSearchText(l.name).includes(q) ||
            normalizeSearchText(l.terminals[0]).includes(q) ||
            normalizeSearchText(l.terminals[1]).includes(q)
        )
        .slice(0, 10),
      matchingStops: allStcpStops
        .filter(
          (s) =>
            normalizeSearchText(s.code).includes(q) ||
            normalizeSearchText(s.name).includes(q)
        )
        .sort((a, b) => {
          const aExact = normalizeSearchText(a.code) === q ? 0 : 1;
          const bExact = normalizeSearchText(b.code) === q ? 0 : 1;
          if (aExact !== bExact) return aExact - bExact;
          const aCode = normalizeSearchText(a.code).startsWith(q) ? 0 : 1;
          const bCode = normalizeSearchText(b.code).startsWith(q) ? 0 : 1;
          return aCode - bCode;
        })
        .slice(0, 8),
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

  const focusedMetroLine =
    mode === "metro" && focusedMetroLineId
      ? lineMap.get(focusedMetroLineId) ?? null
      : null;
  const focusedStcpLine =
    mode === "stcp" && selectedStcpLineId
      ? stcpLineMap.get(selectedStcpLineId) ?? null
      : null;
  const hasDesktopDetail = Boolean(
    selectedTrain || selectedStcpVehicle || focusedMetroLine || focusedStcpLine
  );

  return (
    <aside
      className="pointer-events-none fixed inset-x-3 top-0 z-30 md:inset-x-auto md:top-4 md:left-4 md:w-[356px]"
      style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
    >
      <div
        className={`pointer-events-auto flex flex-col overflow-hidden rounded-2xl border border-black/6 bg-white/90 shadow-xl shadow-slate-900/8 backdrop-blur-xl ${
          hasDesktopDetail
            ? "md:h-[calc(100dvh-6.25rem)]"
            : "max-h-[calc(100dvh-6.25rem)]"
        }`}
      >
        {/* Desktop-only Vehicle Detail or Live Line Thermometer */}
        {selectedTrain || selectedStcpVehicle ? (
          <div className="hidden h-full min-h-0 flex-col md:flex">
            <VehicleDetailView
              train={selectedTrain}
              stcpVehicle={selectedStcpVehicle}
              isFollowing={isFollowing}
              onToggleFollow={onToggleFollow}
              onShowFullLine={onShowFullLine}
              onBack={onBackFromVehicle}
              onSelectMetroStation={onSelectMetroStationById}
              onSelectStcpStop={onPickStcpStopById}
            />
          </div>
        ) : focusedMetroLine ? (
          <div className="hidden h-full min-h-0 flex-col md:flex">
            <LineThermometer
              metroLine={focusedMetroLine}
              metroTrains={activeTrains}
              onBack={onClearFocusedMetroLine}
              onFitLine={() => onFitMetroLine(focusedMetroLine.id)}
              onSelectMetroStation={onSelectMetroStationById}
              onSelectMetroTrain={onSelectMetroTrain}
              onSwitchMetroLine={onFocusMetroLine}
            />
          </div>
        ) : focusedStcpLine ? (
          <div className="hidden h-full min-h-0 flex-col md:flex">
            <LineThermometer
              stcpLine={focusedStcpLine}
              stcpVehicles={activeStcpVehicles}
              onBack={onClearFocusedStcpLine}
              onFitLine={() => onFitStcpLine(focusedStcpLine.id)}
              onSelectStcpStop={onPickStcpStopById}
              onSelectStcpVehicle={onSelectStcpVehicle}
              onSwitchStcpLine={onFocusStcpLine}
            />
          </div>
        ) : null}

        {/* Standard Sidebar Content (hidden on desktop when thermometer/vehicle is open) */}
        <div
          className={`flex min-h-0 flex-1 flex-col overflow-hidden ${
            hasDesktopDetail ? "md:hidden" : ""
          }`}
        >
        {/* Header with dynamic operator logo */}
        <div className="flex items-center justify-between gap-2.5 px-3.5 pt-3 pb-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Image
              src={mode === "metro" ? "/metroportologo.svg" : "/stcp-logo.svg"}
              alt={mode === "metro" ? "Metro do Porto" : "STCP"}
              width={mode === "metro" ? 36 : 58}
              height={36}
              unoptimized
              className={
                mode === "metro"
                  ? "h-9 w-9 shrink-0 rounded-xl shadow-xs"
                  : "h-7 w-auto shrink-0 object-contain"
              }
            />
            <div className="min-w-0 leading-tight">
              <h1 className="truncate text-[14.5px] font-bold tracking-tight text-slate-900">
                Transportes do Porto{" "}
                <span className="font-medium text-sky-600">— Live</span>
              </h1>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-70" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                <span className="truncate tabular-nums">
                  {mode === "metro"
                    ? `${activeTrainCount} metros · Metro & STCP`
                    : `${activeStcpCount} autocarros · Metro & STCP`}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Recolher painel" : "Abrir pesquisa e linhas"}
            className="flex h-9 shrink-0 items-center gap-1 rounded-xl border border-black/8 bg-slate-100/90 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-200/80 md:hidden"
          >
            <span>{mobileOpen ? "Fechar" : "Linhas"}</span>
            {mobileOpen ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Mode Segmented Control with official logos */}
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
              className={`flex h-9 items-center justify-center gap-2 rounded-lg text-xs font-bold transition-all ${
                mode === "metro"
                  ? "bg-white text-slate-900 shadow-sm ring-1 ring-black/6"
                  : "text-slate-500 opacity-75 hover:text-slate-800 hover:opacity-100"
              }`}
            >
              <Image
                src="/metroportologo.svg"
                alt=""
                width={18}
                height={18}
                unoptimized
                className="h-4.5 w-4.5 rounded-sm"
              />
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
              className={`flex h-9 items-center justify-center gap-2 rounded-lg text-xs font-bold transition-all ${
                mode === "stcp"
                  ? "bg-white text-slate-900 shadow-sm ring-1 ring-black/6"
                  : "text-slate-500 opacity-75 hover:text-slate-800 hover:opacity-100"
              }`}
            >
              <Image
                src="/stcp-logo.svg"
                alt="STCP"
                width={52}
                height={19}
                unoptimized
                className="h-4.5 w-auto object-contain"
              />
              <span className="sr-only">STCP</span>
            </button>
          </div>
        </div>

        {/* Mobile quick horizontal chips when collapsed */}
        {!mobileOpen && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-black/5 px-3 py-2 md:hidden">
            {mode === "metro"
              ? lines.map((line) => {
                  const active = visibleLines.has(line.id);
                  return (
                    <button
                      key={line.id}
                      type="button"
                      onClick={() => onFocusMetroLine(line.id)}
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
              : STCP_GROUPS.map((group) => {
                  const activeCount = group.lineIds.filter((id) =>
                    visibleStcpLines.has(id)
                  ).length;
                  const isAny = activeCount > 0;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => onSelectStcpGroup(group.id)}
                      className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-all active:scale-95 ${
                        isAny
                          ? "shadow-xs"
                          : "bg-slate-100/80 text-slate-500 opacity-75"
                      }`}
                      style={
                        isAny
                          ? {
                              backgroundColor: group.color,
                              color: group.textColor,
                            }
                          : undefined
                      }
                    >
                      <span>{group.shortLabel}</span>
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
                    : "Linha (205), paragem ou código (TRD1)..."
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
                  className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-700"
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
                          onFocusMetroLine(line.id);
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
                          onFocusStcpLine(line.id);
                          setQuery("");
                          setIsSearchFocused(false);
                          setMobileOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-50"
                      >
                        <span
                          className="flex h-6 shrink-0 items-center justify-center rounded-full px-2 text-xs font-extrabold"
                          style={{
                            backgroundColor: line.color,
                            color: line.textColor,
                          }}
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
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-slate-900">
                            {stop.name}
                          </span>
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-slate-600 ring-1 ring-slate-200">
                            {stop.code}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {stop.lines.slice(0, 4).map((lid) => {
                            const line = stcpLines.find((l) => l.id === lid);
                            return (
                              <span
                                key={lid}
                                className="rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                                style={{
                                  backgroundColor: line?.color ?? "#0072CE",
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

          {/* Favorites block (visible when no search query is active) */}
          {!hasQuery && favorites.filter((f) => f.mode === mode).length > 0 && (
            <div className="px-3.5 pb-2">
              <div className="mb-1 flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-amber-600">
                <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                <span>Favoritos</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {favorites
                  .filter((f) => f.mode === mode)
                  .map((fav) => (
                    <button
                      key={`${fav.mode}-${fav.id}`}
                      type="button"
                      onClick={() => {
                        onPickFavorite(fav);
                        setMobileOpen(false);
                      }}
                      className="flex max-w-full items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/90 px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition-colors hover:bg-amber-100"
                    >
                      <span className="truncate">{fav.name}</span>
                      {fav.code && (
                        <span className="shrink-0 font-mono text-[9.5px] font-bold text-amber-700">
                          {fav.code}
                        </span>
                      )}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Section header */}
          <div className="flex items-center justify-between px-3.5 pb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {mode === "metro"
                ? "Linhas da rede"
                : `Grupos STCP (${stcpLines.length} linhas)`}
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
            {mode === "stcp" && !isDefaultStcp && (
              <button
                type="button"
                onClick={onResetStcpLines}
                className="text-[11px] font-semibold text-sky-600 hover:underline"
              >
                Padrão
              </button>
            )}
          </div>

          {/* Scrollable lines / group accordions */}
          <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto px-2.5 pb-3">
            {mode === "metro"
              ? lines.map((line) => {
                  const isActive = visibleLines.has(line.id);
                  const count = lineCounts[line.id] ?? 0;
                  return (
                    <button
                      key={line.id}
                      type="button"
                      onClick={() => onFocusMetroLine(line.id)}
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
              : STCP_GROUPS.map((group) => {
                  const isExpanded = expandedGroup === group.id;
                  const groupLines = stcpLines.filter(
                    (l) => l.groupId === group.id
                  );
                  const selectedInGroup = group.lineIds.filter((id) =>
                    visibleStcpLines.has(id)
                  ).length;
                  const allGroupActive =
                    selectedInGroup === group.lineIds.length;
                  const anyGroupActive = selectedInGroup > 0;

                  return (
                    <div
                      key={group.id}
                      className="overflow-hidden rounded-xl border border-black/6 bg-white/75"
                    >
                      {/* Group Accordion Header */}
                      <div className="flex items-center justify-between gap-1.5 px-2 py-2">
                        <button
                          type="button"
                          onClick={() => handleToggleAccordion(group.id)}
                          aria-expanded={isExpanded}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: group.color }}
                          />
                          <span className="truncate text-xs font-bold text-slate-900">
                            {group.label}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelectStcpGroup(group.id)}
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold transition-colors ${
                            allGroupActive
                              ? "shadow-xs"
                              : anyGroupActive
                                ? "bg-slate-200 text-slate-800"
                                : "bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                          }`}
                          style={
                            allGroupActive
                              ? {
                                  backgroundColor: group.color,
                                  color: group.textColor,
                                }
                              : undefined
                          }
                          title={`Mostrar todas as linhas de ${group.shortLabel}`}
                        >
                          {anyGroupActive
                            ? `${selectedInGroup}/${group.lineIds.length}`
                            : "Ver"}
                        </button>
                      </div>

                      {/* Expanded Individual Lines */}
                      {isExpanded && (
                        <div className="flex flex-col gap-1 border-t border-black/5 bg-slate-50/60 p-1.5">
                          {groupLines.map((line) => {
                            const isActive = visibleStcpLines.has(line.id);
                            const isSolo =
                              isActive && visibleStcpLines.size === 1;
                            const count = stcpLineCounts[line.id] ?? 0;
                            return (
                              <button
                                key={line.id}
                                type="button"
                                onClick={() => onFocusStcpLine(line.id)}
                                aria-pressed={isActive}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-all ${
                                  isSolo
                                    ? "bg-white shadow-xs ring-1 ring-slate-300"
                                    : isActive
                                      ? "bg-white/90 hover:bg-white"
                                      : "opacity-55 hover:bg-white/60 hover:opacity-90"
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span
                                    className="flex h-5.5 min-w-[2.25rem] shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold"
                                    style={{
                                      backgroundColor: isActive
                                        ? line.color
                                        : "#94a3b8",
                                      color: isActive
                                        ? line.textColor
                                        : "#FFFFFF",
                                    }}
                                  >
                                    {line.id}
                                  </span>
                                  <span className="truncate text-[11px] font-medium text-slate-700">
                                    {line.terminals[0]} – {line.terminals[1]}
                                  </span>
                                </div>
                                <span className="shrink-0 font-mono text-[10px] font-bold tabular-nums text-slate-500">
                                  {isActive ? count : ""}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
          </div>

          {mode === "stcp" && (
            <div className="border-t border-black/5 bg-slate-50/75 px-3.5 py-2 text-[10px] leading-snug text-slate-500">
              Percursos e paragens · GTFS oficial STCP (16-12-2026)
            </div>
          )}
        </div>
        </div>
      </div>
    </aside>
  );
}
