"use client";

import {
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  type WheelEvent,
} from "react";
import Image from "next/image";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Search,
  Star,
  Terminal,
  X,
} from "lucide-react";
import type { BusNetwork } from "@/lib/bus-engine";
import {
  lineMap,
  lines,
  normalizeSearchText,
  stationsWithSearch,
} from "@/lib/metro-engine";
import LineThermometer from "@/components/LineThermometer";
import VehicleDetailView from "@/components/VehicleDetailView";
import type { BusLine, BusStopWithLines, BusVehicle, TransitMode } from "@/types/bus";
import type { ActiveTrain, LineId, MetroLine, Station } from "@/types/metro";
import { STCP_GROUPS, type StcpGroupId } from "@/types/stcp";
import { UNIR_GROUPS, type UnirGroupId } from "@/types/unir";

export interface FavoriteEntry {
  id: string;
  mode: TransitMode;
  name: string;
  code?: string;
}

interface SearchOption {
  key: string;
  originMode: TransitMode;
  kind: "line" | "stop";
  badgeText: string;
  badgeBg: string;
  badgeColor: string;
  isPill: boolean;
  title: string;
  subtitle?: string;
  code?: string;
  linePills?: { id: string; bg: string; fg: string }[];
  onSelect: () => void;
}

interface SidebarProps {
  mode: TransitMode;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSearchFocus: () => void;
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
  stcpNetwork: BusNetwork<StcpGroupId> | null;
  stcpLoading: boolean;
  activeStcpCount: number;
  activeStcpVehicles: BusVehicle[];
  stcpLineCounts: Record<string, number>;
  visibleStcpLines: Set<string>;
  selectedStcpLineId: string | null;
  onClearFocusedStcpLine: () => void;
  onFitStcpLine: (lineId: string) => void;
  onSelectStcpGroup: (groupId: StcpGroupId, forceActivate?: boolean) => void;
  onFocusStcpLine: (lineId: string) => void;
  onClearStcpLines: () => void;
  onPickStcpStop: (stop: BusStopWithLines) => void;
  onPickStcpStopById: (stopId: string) => void;
  onSelectStcpVehicle: (vehicleId: string) => void;
  unirNetwork: BusNetwork<UnirGroupId> | null;
  unirLoading: boolean;
  activeUnirCount: number;
  activeUnirVehicles: BusVehicle[];
  unirLineCounts: Record<string, number>;
  unirLiveCountsByLine?: Record<string, number>;
  unirLiveTotal?: number;
  visibleUnirLines: Set<string>;
  selectedUnirLineId: string | null;
  onClearFocusedUnirLine: () => void;
  onFitUnirLine: (lineId: string) => void;
  onSelectUnirGroup: (groupId: UnirGroupId, forceActivate?: boolean) => void;
  onFocusUnirLine: (lineId: string) => void;
  onClearUnirLines: () => void;
  onPickUnirStop: (stop: BusStopWithLines) => void;
  onPickUnirStopById: (stopId: string) => void;
  onSelectUnirVehicle: (vehicleId: string) => void;
  selectedTrain: ActiveTrain | null;
  selectedStcpVehicle: BusVehicle | null;
  selectedUnirVehicle: BusVehicle | null;
  isFollowing: boolean;
  onToggleFollow: () => void;
  onShowFullLine: () => void;
  onBackFromVehicle: () => void;
}

const MODE_LABELS: Record<TransitMode, string> = {
  metro: "Metro",
  stcp: "STCP",
  unir: "UNIR",
};

export default function Sidebar({
  mode,
  searchInputRef,
  onSearchFocus,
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
  stcpNetwork,
  stcpLoading,
  activeStcpCount,
  activeStcpVehicles,
  stcpLineCounts,
  visibleStcpLines,
  selectedStcpLineId,
  onClearFocusedStcpLine,
  onFitStcpLine,
  onSelectStcpGroup,
  onFocusStcpLine,
  onClearStcpLines,
  onPickStcpStop,
  onPickStcpStopById,
  onSelectStcpVehicle,
  unirNetwork,
  unirLoading,
  activeUnirCount,
  activeUnirVehicles,
  unirLineCounts,
  unirLiveCountsByLine,
  unirLiveTotal = 0,
  visibleUnirLines,
  selectedUnirLineId,
  onClearFocusedUnirLine,
  onFitUnirLine,
  onSelectUnirGroup,
  onFocusUnirLine,
  onClearUnirLines,
  onPickUnirStop,
  onPickUnirStopById,
  onSelectUnirVehicle,
  selectedTrain,
  selectedStcpVehicle,
  selectedUnirVehicle,
  isFollowing,
  onToggleFollow,
  onShowFullLine,
  onBackFromVehicle,
}: SidebarProps) {
  const [query, setQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Both STCP and UNIR start with ALL groups/accordions collapsed
  const [expandedStcpGroup, setExpandedStcpGroup] = useState<StcpGroupId | null>(
    null
  );
  const [expandedUnirGroup, setExpandedUnirGroup] = useState<UnirGroupId | null>(
    null
  );
  const [unirLotFilter, setUnirLotFilter] = useState("");
  const chipsScrollRef = useRef<HTMLDivElement | null>(null);
  const chipsDragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startScrollLeft: number;
    dragged: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startScrollLeft: 0,
    dragged: false,
  });
  const [isDraggingChips, setIsDraggingChips] = useState(false);

  const handleChipsPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    const el = chipsScrollRef.current;
    if (!el) return;
    chipsDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      dragged: false,
    };
  };

  const handleChipsPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = chipsDragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const el = chipsScrollRef.current;
    if (!el) return;
    const dx = e.clientX - drag.startX;
    if (!drag.dragged && Math.abs(dx) > 4) {
      drag.dragged = true;
      setIsDraggingChips(true);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors
      }
    }
    if (drag.dragged) {
      el.scrollLeft = drag.startScrollLeft - dx;
    }
  };

  const endChipsDrag = (e: PointerEvent<HTMLDivElement>) => {
    const drag = chipsDragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const el = chipsScrollRef.current;
    if (el && drag.dragged) {
      try {
        if (el.hasPointerCapture(e.pointerId)) {
          el.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }
    }
    drag.active = false;
    drag.pointerId = null;
    setIsDraggingChips(false);
    if (drag.dragged) {
      window.setTimeout(() => {
        chipsDragRef.current.dragged = false;
      }, 0);
    }
  };

  const handleChipsClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (chipsDragRef.current.dragged) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleChipsWheel = (e: WheelEvent<HTMLDivElement>) => {
    const el = chipsScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  };

  const allMetroVisible = visibleLines.size === lines.length;
  const stcpTotalLines = stcpNetwork?.lines.length ?? 0;
  const unirTotalLines = unirNetwork?.lines.length ?? 0;

  const handleToggleStcpAccordion = (groupId: StcpGroupId) => {
    if (expandedStcpGroup === groupId) {
      setExpandedStcpGroup(null);
      return;
    }
    setExpandedStcpGroup(groupId);
    onSelectStcpGroup(groupId, true);
  };

  const handleToggleUnirAccordion = (groupId: UnirGroupId) => {
    setUnirLotFilter("");
    setExpandedUnirGroup((prev) => (prev === groupId ? null : groupId));
  };

  // Unified global search across Metro, STCP, and UNIR using pre-normalized strings
  const searchResults = useMemo<SearchOption[]>(() => {
    const q = normalizeSearchText(query);
    if (!q) return [];

    const metroItems: SearchOption[] = [];
    for (const l of lines) {
      if (
        normalizeSearchText(l.name).includes(q) ||
        normalizeSearchText(l.shortName) === q ||
        normalizeSearchText(`linha ${l.shortName}`).includes(q) ||
        normalizeSearchText(l.terminals[0]).includes(q) ||
        normalizeSearchText(l.terminals[1]).includes(q)
      ) {
        metroItems.push({
          key: `metro-l-${l.id}`,
          originMode: "metro",
          kind: "line",
          badgeText: l.shortName,
          badgeBg: l.color,
          badgeColor: l.textColor,
          isPill: false,
          title: l.name,
          subtitle: `${l.terminals[0]} – ${l.terminals[1]}`,
          onSelect: () => {
            if (mode !== "metro") onChangeMode("metro");
            onFocusMetroLine(l.id);
          },
        });
      }
    }
    for (const s of stationsWithSearch) {
      if (s.normName.includes(q) || s.normMunicipality.includes(q)) {
        metroItems.push({
          key: `metro-s-${s.id}`,
          originMode: "metro",
          kind: "stop",
          badgeText: "M",
          badgeBg: "#00305F",
          badgeColor: "#FFFFFF",
          isPill: false,
          title: s.name,
          subtitle: s.municipality,
          linePills: s.lines.map((lid) => {
            const line = lineMap.get(lid);
            return {
              id: lid,
              bg: line?.color ?? "#64748b",
              fg: line?.textColor ?? "#FFFFFF",
            };
          }),
          onSelect: () => {
            if (mode !== "metro") onChangeMode("metro");
            onPickStation(s);
          },
        });
      }
      if (metroItems.length >= 12) break;
    }

    const buildBusResults = <G extends string>(
      op: "stcp" | "unir",
      net: BusNetwork<G> | null,
      fallbackColor: string,
      onFocusLine: (id: string) => void,
      onPickStop: (st: BusStopWithLines) => void
    ): SearchOption[] => {
      if (!net) return [];
      const items: SearchOption[] = [];
      const matchedLines = net.linesWithSearch
        .filter(
          (entry) =>
            entry.normId.includes(q) ||
            entry.normName.includes(q) ||
            entry.normTerminals.includes(q)
        )
        .slice(0, op === mode ? 8 : 4);

      for (const { line } of matchedLines) {
        items.push({
          key: `${op}-l-${line.id}`,
          originMode: op,
          kind: "line",
          badgeText: line.id,
          badgeBg: line.color,
          badgeColor: line.textColor,
          isPill: true,
          title: `${op.toUpperCase()} ${line.id}`,
          subtitle: `${line.terminals[0]} – ${line.terminals[1]}`,
          onSelect: () => {
            if (mode !== op) onChangeMode(op);
            onFocusLine(line.id);
          },
        });
      }

      const matchedStops = net.allStops
        .filter((s) => s.normCode.includes(q) || s.normName.includes(q))
        .sort((a, b) => {
          const aExact = a.normCode === q ? 0 : 1;
          const bExact = b.normCode === q ? 0 : 1;
          if (aExact !== bExact) return aExact - bExact;
          const aPrefix = a.normCode.startsWith(q) ? 0 : 1;
          const bPrefix = b.normCode.startsWith(q) ? 0 : 1;
          return aPrefix - bPrefix;
        })
        .slice(0, op === mode ? 8 : 4);

      for (const stop of matchedStops) {
        items.push({
          key: `${op}-s-${stop.id}`,
          originMode: op,
          kind: "stop",
          badgeText: op === "unir" ? "U" : "S",
          badgeBg: fallbackColor,
          badgeColor: "#FFFFFF",
          isPill: false,
          title: stop.name,
          code: stop.code,
          linePills: stop.lines.slice(0, 4).map((lid) => {
            const line = net.lineMap.get(lid);
            return {
              id: lid,
              bg: line?.color ?? fallbackColor,
              fg: line?.textColor ?? "#FFFFFF",
            };
          }),
          onSelect: () => {
            if (mode !== op) onChangeMode(op);
            onPickStop(stop);
          },
        });
      }
      return items;
    };

    const stcpItems = buildBusResults(
      "stcp",
      stcpNetwork,
      "#0072CE",
      onFocusStcpLine,
      onPickStcpStop
    );
    const unirItems = buildBusResults(
      "unir",
      unirNetwork,
      "#009B77",
      onFocusUnirLine,
      onPickUnirStop
    );

    // Prioritize current active mode first
    const ordered: SearchOption[] =
      mode === "metro"
        ? [...metroItems, ...stcpItems, ...unirItems]
        : mode === "stcp"
          ? [...stcpItems, ...metroItems, ...unirItems]
          : [...unirItems, ...metroItems, ...stcpItems];

    return ordered.slice(0, 16);
  }, [
    query,
    mode,
    stcpNetwork,
    unirNetwork,
    onChangeMode,
    onFocusMetroLine,
    onPickStation,
    onFocusStcpLine,
    onPickStcpStop,
    onFocusUnirLine,
    onPickUnirStop,
  ]);

  const handleSelectOption = (opt: SearchOption) => {
    opt.onSelect();
    setQuery("");
    setHighlightIdx(0);
    setIsSearchFocused(false);
    setMobileOpen(false);
  };

  const handleClearSearch = () => {
    setQuery("");
    setHighlightIdx(0);
    searchInputRef.current?.focus();
  };

  const hasQuery = query.trim().length > 0;
  const focusedMetroLine: MetroLine | null =
    mode === "metro" && focusedMetroLineId
      ? lineMap.get(focusedMetroLineId) ?? null
      : null;
  const focusedStcpLine: BusLine<StcpGroupId> | null =
    mode === "stcp" && selectedStcpLineId
      ? stcpNetwork?.lineMap.get(selectedStcpLineId) ?? null
      : null;
  const focusedUnirLine: BusLine<UnirGroupId> | null =
    mode === "unir" && selectedUnirLineId
      ? unirNetwork?.lineMap.get(selectedUnirLineId) ?? null
      : null;

  const activeBusVehicle =
    mode === "stcp"
      ? selectedStcpVehicle
      : mode === "unir"
        ? selectedUnirVehicle
        : null;

  const hasDesktopDetail = Boolean(
    selectedTrain ||
      activeBusVehicle ||
      focusedMetroLine ||
      focusedStcpLine ||
      focusedUnirLine
  );

  const modeFavorites = favorites.filter((f) => f.mode === mode);
  const logoSrc =
    mode === "metro"
      ? "/metroportologo.svg"
      : mode === "stcp"
        ? "/stcp-logo.svg"
        : "/unir-logo.png";

  return (
    <aside
      className="pointer-events-none fixed inset-x-3 top-0 z-30 md:inset-x-auto md:top-4 md:left-4 md:w-[364px]"
      style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
    >
      <div
        className={`pointer-events-auto flex flex-col overflow-hidden rounded-2xl border border-black/6 bg-white/92 shadow-xl shadow-slate-900/8 backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/90 dark:shadow-black/45 ${
          hasDesktopDetail
            ? "md:h-[calc(100dvh-6.25rem)]"
            : "max-h-[calc(100dvh-6.25rem)]"
        }`}
      >
        {/* Desktop-only Vehicle Detail or Live Line Thermometer */}
        {selectedTrain || activeBusVehicle ? (
          <div className="hidden h-full min-h-0 flex-col md:flex">
            <VehicleDetailView
              train={selectedTrain}
              busVehicle={activeBusVehicle}
              busLineMap={
                mode === "unir" ? unirNetwork?.lineMap : stcpNetwork?.lineMap
              }
              getBusUpcomingStops={
                mode === "unir"
                  ? unirNetwork?.getVehicleUpcomingStops
                  : stcpNetwork?.getVehicleUpcomingStops
              }
              isFollowing={isFollowing}
              onToggleFollow={onToggleFollow}
              onShowFullLine={onShowFullLine}
              onBack={onBackFromVehicle}
              onSelectMetroStation={onSelectMetroStationById}
              onSelectBusStop={
                mode === "unir" ? onPickUnirStopById : onPickStcpStopById
              }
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
              busOperator="stcp"
              busLine={focusedStcpLine}
              busVehicles={activeStcpVehicles}
              busStopMap={stcpNetwork?.stopMap}
              busLineMap={stcpNetwork?.lineMap}
              onBack={onClearFocusedStcpLine}
              onFitLine={() => onFitStcpLine(focusedStcpLine.id)}
              onSelectBusStop={onPickStcpStopById}
              onSelectBusVehicle={onSelectStcpVehicle}
              onSwitchBusLine={onFocusStcpLine}
            />
          </div>
        ) : focusedUnirLine ? (
          <div className="hidden h-full min-h-0 flex-col md:flex">
            <LineThermometer
              busOperator="unir"
              busLine={focusedUnirLine}
              busVehicles={activeUnirVehicles}
              busStopMap={unirNetwork?.stopMap}
              busLineMap={unirNetwork?.lineMap}
              onBack={onClearFocusedUnirLine}
              onFitLine={() => onFitUnirLine(focusedUnirLine.id)}
              onSelectBusStop={onPickUnirStopById}
              onSelectBusVehicle={onSelectUnirVehicle}
              onSwitchBusLine={onFocusUnirLine}
            />
          </div>
        ) : null}

        {/* Standard Sidebar Content */}
        <div
          className={`flex min-h-0 flex-1 flex-col overflow-hidden ${
            hasDesktopDetail ? "md:hidden" : ""
          }`}
        >
          {/* Header with dynamic operator logo */}
          <div className="flex items-center justify-between gap-2.5 px-3.5 pt-3 pb-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <Image
                src={logoSrc}
                alt={MODE_LABELS[mode]}
                width={mode === "metro" ? 36 : mode === "unir" ? 68 : 58}
                height={mode === "unir" ? 28 : 36}
                unoptimized
                className={
                  mode === "metro"
                    ? "h-9 w-9 shrink-0 rounded-xl bg-white p-0.5 shadow-xs"
                    : mode === "unir"
                      ? "h-7 w-auto shrink-0 object-contain dark:rounded-lg dark:bg-white/95 dark:px-1.5 dark:py-0.5"
                      : "h-7 w-auto shrink-0 object-contain"
                }
              />
              <div className="min-w-0 leading-tight">
                <h1 className="truncate text-[14.5px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Transportes do Porto{" "}
                  <span
                    className={
                      mode === "unir"
                        ? "font-medium text-[#009B77]"
                        : "font-medium text-sky-600 dark:text-sky-400"
                    }
                  >
                    — Live
                  </span>
                </h1>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span
                      className={`relative inline-flex h-2 w-2 rounded-full ${
                        mode === "unir"
                          ? unirTotalLines > 0 &&
                            (visibleUnirLines.size > 0 || unirLiveTotal > 0)
                            ? "bg-[#009B77]"
                            : "bg-slate-400"
                          : mode === "stcp"
                            ? visibleStcpLines.size > 0
                              ? "bg-emerald-500"
                              : "bg-slate-400"
                            : "bg-sky-500"
                      }`}
                    />
                  </span>
                  <span className="truncate tabular-nums">
                    {mode === "metro"
                      ? `${activeTrainCount} metros · Metro · STCP · UNIR`
                      : mode === "stcp"
                        ? visibleStcpLines.size === 0
                          ? "STCP · Nenhuma linha ativa"
                          : `${activeStcpCount} autocarros · ${visibleStcpLines.size} linha(s)`
                        : unirTotalLines === 0
                          ? "UNIR · Aguarda importação GTFS"
                          : visibleUnirLines.size === 0
                            ? unirLiveTotal > 0
                              ? `UNIR · ${unirLiveTotal} autocarros GPS ao vivo`
                              : "UNIR · Nenhum lote ativo"
                            : `${activeUnirCount} autocarros · ${visibleUnirLines.size} linha(s)`}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? "Recolher painel" : "Abrir pesquisa e linhas"}
              className="flex h-9 shrink-0 items-center gap-1 rounded-xl border border-black/8 bg-slate-100/90 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-200/80 md:hidden dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
            >
              <span>{mobileOpen ? "Fechar" : "Linhas"}</span>
              {mobileOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* 3-Mode Segmented Control: Metro | STCP | UNIR */}
          <div className="px-3.5 pb-2.5">
            <div
              className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100/95 p-1 ring-1 ring-black/5 dark:bg-slate-800/90 dark:ring-white/10"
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
                    ? "bg-white text-slate-900 shadow-sm ring-1 ring-black/6 dark:bg-slate-900 dark:text-slate-100 dark:ring-white/10"
                    : "text-slate-500 opacity-75 hover:text-slate-800 hover:opacity-100 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Image
                  src="/metroportologo.svg"
                  alt=""
                  width={16}
                  height={16}
                  unoptimized
                  className="h-4 w-4 rounded-sm bg-white p-[1px]"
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
                className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-all ${
                  mode === "stcp"
                    ? "bg-white text-slate-900 shadow-sm ring-1 ring-black/6 dark:bg-slate-900 dark:text-slate-100 dark:ring-white/10"
                    : "text-slate-500 opacity-75 hover:text-slate-800 hover:opacity-100 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Image
                  src="/stcp-logo.svg"
                  alt="STCP"
                  width={44}
                  height={16}
                  unoptimized
                  className="h-4 w-auto object-contain"
                />
                <span className="sr-only">STCP</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "unir"}
                onClick={() => {
                  onChangeMode("unir");
                  setQuery("");
                }}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-all ${
                  mode === "unir"
                    ? "bg-white text-[#009B77] shadow-sm ring-1 ring-[#009B77]/35 dark:bg-slate-900 dark:text-emerald-400 dark:ring-emerald-500/40"
                    : "text-slate-500 opacity-75 hover:text-[#009B77] hover:opacity-100 dark:text-slate-400 dark:hover:text-emerald-400"
                }`}
              >
                <Image
                  src="/unir-logo.png"
                  alt="UNIR"
                  width={44}
                  height={18}
                  unoptimized
                  className="h-[17px] w-auto object-contain dark:rounded dark:bg-white/95 dark:px-1 dark:py-[1px]"
                />
                <span className="sr-only">UNIR</span>
              </button>
            </div>
          </div>

          {/* Mobile quick horizontal chips when collapsed */}
          {!mobileOpen && (
            <div
              ref={chipsScrollRef}
              onPointerDown={handleChipsPointerDown}
              onPointerMove={handleChipsPointerMove}
              onPointerUp={endChipsDrag}
              onPointerCancel={endChipsDrag}
              onClickCapture={handleChipsClickCapture}
              onWheel={handleChipsWheel}
              className={`no-scrollbar flex select-none touch-pan-x items-center gap-1.5 overflow-x-auto border-t border-black/5 px-3 py-2 md:hidden dark:border-white/10 ${
                isDraggingChips ? "cursor-grabbing" : "cursor-grab"
              }`}
            >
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
                            ? "bg-white text-slate-900 shadow-xs ring-1 ring-black/10 dark:bg-slate-800 dark:text-slate-100 dark:ring-white/15"
                            : "bg-slate-100/70 text-slate-400 opacity-65 dark:bg-slate-800/60"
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
                : mode === "stcp"
                  ? STCP_GROUPS.map((group) => {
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
                              : "bg-slate-100/80 text-slate-500 opacity-85 dark:bg-slate-800 dark:text-slate-300"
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
                    })
                  : UNIR_GROUPS.map((group) => {
                      const grpLines = unirNetwork?.linesByGroup.get(group.id) ?? [];
                      const isAny = grpLines.some((l) =>
                        visibleUnirLines.has(l.id)
                      );
                      return (
                        <button
                          key={group.id}
                          type="button"
                          disabled={grpLines.length === 0}
                          onClick={() => onSelectUnirGroup(group.id)}
                          title={group.label}
                          className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-bold transition-all active:scale-95 disabled:opacity-45 ${
                            isAny
                              ? "shadow-xs"
                              : "bg-slate-100/80 text-slate-600 opacity-90 dark:bg-slate-800 dark:text-slate-200"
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
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: isAny
                                ? group.textColor
                                : group.color,
                            }}
                          />
                          <span>{group.shortLabel}</span>
                        </button>
                      );
                    })}
            </div>
          )}

          {/* Body: always visible on desktop, expandable on mobile */}
          <div
            className={`flex-col overflow-hidden border-t border-black/5 dark:border-white/10 ${
              mobileOpen ? "flex" : "hidden md:flex"
            }`}
          >
            {/* Unified Global Search Bar */}
            <div className="relative px-3.5 pt-3 pb-2.5">
              <div className="flex items-center gap-2 rounded-xl border border-black/8 bg-slate-100/85 px-3 transition-colors focus-within:border-sky-500/60 focus-within:bg-white dark:border-white/10 dark:bg-slate-800/80 dark:focus-within:border-sky-400/60 dark:focus-within:bg-slate-800">
                <Search className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightIdx(0);
                  }}
                  onFocus={() => {
                    setIsSearchFocused(true);
                    onSearchFocus();
                  }}
                  onBlur={() => setTimeout(() => setIsSearchFocused(false), 160)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setHighlightIdx((i) =>
                        searchResults.length > 0
                          ? (i + 1) % searchResults.length
                          : 0
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setHighlightIdx((i) =>
                        searchResults.length > 0
                          ? (i - 1 + searchResults.length) % searchResults.length
                          : 0
                      );
                    } else if (e.key === "Enter" && searchResults[highlightIdx]) {
                      e.preventDefault();
                      handleSelectOption(searchResults[highlightIdx]);
                    } else if (e.key === "Escape") {
                      setIsSearchFocused(false);
                      setQuery("");
                      searchInputRef.current?.blur();
                    }
                  }}
                  placeholder="Pesquisar estação, linha (205, 5001) ou código..."
                  aria-label="Pesquisa global de estações, linhas e paragens"
                  className="h-9.5 w-full bg-transparent text-base text-slate-900 placeholder:text-slate-400 focus:outline-none md:text-sm dark:text-slate-100"
                />
                {query && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleClearSearch}
                    aria-label="Limpar pesquisa"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {isSearchFocused && hasQuery && (
                <div className="mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-black/8 bg-white shadow-xl dark:border-white/10 dark:bg-slate-900">
                  {searchResults.length === 0 ? (
                    <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400">
                      Nenhum resultado encontrado.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {searchResults.map((opt, idx) => {
                        const isOtherMode = opt.originMode !== mode;
                        const isActiveRow = idx === highlightIdx;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onMouseEnter={() => setHighlightIdx(idx)}
                            onClick={() => handleSelectOption(opt)}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                              isActiveRow
                                ? "bg-slate-100 dark:bg-slate-800"
                                : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              {opt.kind === "line" && (
                                <span
                                  className={`flex h-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${
                                    opt.isPill ? "px-2" : "w-6"
                                  }`}
                                  style={{
                                    backgroundColor: opt.badgeBg,
                                    color: opt.badgeColor,
                                  }}
                                >
                                  {opt.badgeText}
                                </span>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                    {opt.title}
                                  </span>
                                  {opt.code && (
                                    <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 font-mono text-[9px] font-bold text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                                      {opt.code}
                                    </span>
                                  )}
                                  {isOtherMode && (
                                    <span
                                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                        opt.originMode === "unir"
                                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                                          : opt.originMode === "stcp"
                                            ? "bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300"
                                            : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                                      }`}
                                    >
                                      {MODE_LABELS[opt.originMode]}
                                    </span>
                                  )}
                                </div>
                                {opt.subtitle && (
                                  <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                    {opt.subtitle}
                                  </div>
                                )}
                              </div>
                            </div>
                            {opt.linePills && opt.linePills.length > 0 && (
                              <div className="flex shrink-0 items-center gap-1">
                                {opt.linePills.map((p) => (
                                  <span
                                    key={p.id}
                                    className="rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                                    style={{
                                      backgroundColor: p.bg,
                                      color: p.fg,
                                    }}
                                  >
                                    {p.id}
                                  </span>
                                ))}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Favorites block */}
            {!hasQuery && modeFavorites.length > 0 && (
              <div className="px-3.5 pb-2">
                <div className="mb-1 flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                  <span>Favoritos</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {modeFavorites.map((fav) => (
                    <button
                      key={`${fav.mode}-${fav.id}`}
                      type="button"
                      onClick={() => {
                        onPickFavorite(fav);
                        setMobileOpen(false);
                      }}
                      className="flex max-w-full items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/90 px-2.5 py-1 text-[11px] font-semibold text-slate-800 transition-colors hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-100 dark:hover:bg-amber-900/50"
                    >
                      <span className="truncate">{fav.name}</span>
                      {fav.code && (
                        <span className="shrink-0 font-mono text-[9.5px] font-bold text-amber-700 dark:text-amber-400">
                          {fav.code}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Discrete clean-state helper message for STCP */}
            {!hasQuery && mode === "stcp" && visibleStcpLines.size === 0 && (
              <div className="mx-3.5 mb-2.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-3 py-2 text-[11.5px] leading-snug text-slate-500 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-400">
                Escolhe um grupo ou pesquisa uma linha/paragem para começar.
              </div>
            )}

            {/* Discrete clean-state or GTFS setup notice for UNIR */}
            {!hasQuery && mode === "unir" && (
              unirLoading ? (
                <div className="mx-3.5 mb-2.5 rounded-xl bg-emerald-50/80 px-3 py-2 text-[11.5px] text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  A carregar rede UNIR…
                </div>
              ) : unirTotalLines === 0 ? (
                <div className="mx-3.5 mb-2.5 flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-3 py-2.5 text-[11px] leading-snug text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#009B77] dark:text-emerald-400" />
                  <div>
                    <div className="font-semibold">GTFS UNIR ainda não importado</div>
                    <p className="mt-0.5 opacity-85">
                      Extrai os ficheiros oficiais para{" "}
                      <code className="rounded bg-white/70 px-1 font-mono text-[10px] dark:bg-black/30">
                        gtfs-input/unir/
                      </code>{" "}
                      e corre{" "}
                      <code className="rounded bg-white/70 px-1 font-mono text-[10px] dark:bg-black/30">
                        node scripts/parse-unir-gtfs.mjs
                      </code>
                      .
                    </p>
                  </div>
                </div>
              ) : visibleUnirLines.size === 0 ? (
                <div className="mx-3.5 mb-2.5 rounded-xl border border-dashed border-emerald-200 bg-emerald-50/50 px-3 py-2 text-[11.5px] leading-snug text-slate-600 dark:border-emerald-800/50 dark:bg-emerald-950/25 dark:text-slate-300">
                  Escolhe um lote ou pesquisa uma linha/paragem para começar.
                </div>
              ) : null
            )}

            {/* Section header */}
            <div className="flex items-center justify-between px-3.5 pb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {mode === "metro"
                  ? "Linhas da rede"
                  : mode === "stcp"
                    ? `Grupos STCP${stcpTotalLines > 0 ? ` (${stcpTotalLines} linhas)` : ""}`
                    : `Lotes UNIR${unirTotalLines > 0 ? ` (${unirTotalLines} linhas)` : " (5 lotes)"}`}
              </span>
              {mode === "metro" && !allMetroVisible && (
                <button
                  type="button"
                  onClick={onResetLines}
                  className="text-[11px] font-semibold text-sky-600 hover:underline dark:text-sky-400"
                >
                  Mostrar todas
                </button>
              )}
              {mode === "stcp" && visibleStcpLines.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setExpandedStcpGroup(null);
                    onClearStcpLines();
                  }}
                  className="text-[11px] font-semibold text-sky-600 hover:underline dark:text-sky-400"
                >
                  Limpar
                </button>
              )}
              {mode === "unir" && visibleUnirLines.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setExpandedUnirGroup(null);
                    onClearUnirLines();
                  }}
                  className="text-[11px] font-semibold text-[#009B77] hover:underline dark:text-emerald-400"
                >
                  Limpar
                </button>
              )}
            </div>

            {/* Scrollable lines / group accordions */}
            <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto px-2.5 pb-3">
              {mode === "metro" ? (
                lines.map((line) => {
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
                          ? "bg-white/85 shadow-xs ring-1 ring-black/6 hover:bg-white dark:bg-slate-800/80 dark:ring-white/10 dark:hover:bg-slate-800"
                          : "opacity-45 hover:bg-slate-100/70 hover:opacity-80 dark:hover:bg-slate-800/40"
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
                          <div className="truncate text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                            {line.name}
                          </div>
                          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {line.terminals[0]} – {line.terminals[1]}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                        {count}
                      </span>
                    </button>
                  );
                })
              ) : mode === "stcp" ? (
                stcpLoading && !stcpNetwork ? (
                  <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    A carregar rede STCP…
                  </div>
                ) : (
                  STCP_GROUPS.map((group) => {
                    const isExpanded = expandedStcpGroup === group.id;
                    const groupLines =
                      stcpNetwork?.linesByGroup.get(group.id) ?? [];
                    const totalInGroup =
                      groupLines.length > 0
                        ? groupLines.length
                        : group.lineIds.length;
                    const selectedInGroup = groupLines.filter((l) =>
                      visibleStcpLines.has(l.id)
                    ).length;
                    const allGroupActive =
                      totalInGroup > 0 && selectedInGroup === totalInGroup;
                    const anyGroupActive = selectedInGroup > 0;

                    return (
                      <div
                        key={group.id}
                        className="overflow-hidden rounded-xl border border-black/6 bg-white/75 dark:border-white/10 dark:bg-slate-800/60"
                      >
                        <div className="flex items-center justify-between gap-1.5 px-2 py-2">
                          <button
                            type="button"
                            onClick={() => handleToggleStcpAccordion(group.id)}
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
                            <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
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
                                  ? "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100"
                                  : "bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:bg-slate-700/70 dark:text-slate-300"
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
                              ? `${selectedInGroup}/${totalInGroup}`
                              : "Ver"}
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="flex flex-col gap-1 border-t border-black/5 bg-slate-50/60 p-1.5 dark:border-white/5 dark:bg-slate-900/45">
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
                                      ? "bg-white shadow-xs ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600"
                                      : isActive
                                        ? "bg-white/90 hover:bg-white dark:bg-slate-800/80 dark:hover:bg-slate-800"
                                        : "opacity-55 hover:bg-white/60 hover:opacity-90 dark:hover:bg-slate-800/50"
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
                                    <span className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-200">
                                      {line.terminals[0]} – {line.terminals[1]}
                                    </span>
                                  </div>
                                  <span className="shrink-0 font-mono text-[10px] font-bold tabular-nums text-slate-500 dark:text-slate-400">
                                    {isActive ? count : ""}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )
              ) : (
                UNIR_GROUPS.map((group) => {
                  const isExpanded = expandedUnirGroup === group.id;
                  const groupLines =
                    unirNetwork?.linesByGroup.get(group.id) ?? [];
                  const totalInGroup = groupLines.length;
                  const selectedInGroup = groupLines.filter((l) =>
                    visibleUnirLines.has(l.id)
                  ).length;
                  const allGroupActive =
                    totalInGroup > 0 && selectedInGroup === totalInGroup;
                  const anyGroupActive = selectedInGroup > 0;

                  return (
                    <div
                      key={group.id}
                      className="overflow-hidden rounded-xl border border-black/6 bg-white/75 dark:border-white/10 dark:bg-slate-800/60"
                    >
                      <div className="flex items-center justify-between gap-1.5 px-2 py-2">
                        <button
                          type="button"
                          onClick={() => handleToggleUnirAccordion(group.id)}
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
                          <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                            {group.label}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={totalInGroup === 0}
                          onClick={() => onSelectUnirGroup(group.id)}
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold transition-colors disabled:opacity-50 ${
                            allGroupActive
                              ? "shadow-xs"
                              : anyGroupActive
                                ? "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100"
                                : "bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:bg-slate-700/70 dark:text-slate-300"
                          }`}
                          style={
                            allGroupActive
                              ? {
                                  backgroundColor: group.color,
                                  color: group.textColor,
                                }
                              : undefined
                          }
                          title={`Mostrar linhas de ${group.shortLabel}`}
                        >
                          {totalInGroup === 0
                            ? "0"
                            : anyGroupActive
                              ? `${selectedInGroup}/${totalInGroup}`
                              : "Ver"}
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="flex flex-col gap-1 border-t border-black/5 bg-slate-50/60 p-1.5 dark:border-white/5 dark:bg-slate-900/45">
                          {groupLines.length > 15 && (
                            <div className="relative mb-0.5">
                              <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                              <input
                                type="text"
                                value={unirLotFilter}
                                onChange={(e) => setUnirLotFilter(e.target.value)}
                                placeholder="Filtrar linha neste lote…"
                                className="h-7 w-full rounded-lg border border-black/8 bg-white pr-6 pl-6 text-[11px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#009B77]/60 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
                              />
                              {unirLotFilter && (
                                <button
                                  type="button"
                                  onClick={() => setUnirLotFilter("")}
                                  aria-label="Limpar filtro"
                                  className="absolute top-1/2 right-1.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )}
                          <div className="flex max-h-72 flex-col gap-1 overflow-y-auto pr-0.5">
                          {groupLines.length === 0 ? (
                            <div className="px-2 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                              Sem linhas importadas neste lote.
                            </div>
                          ) : (
                            groupLines
                              .filter((line) => {
                                const nf = normalizeSearchText(unirLotFilter);
                                if (!nf) return true;
                                return (
                                  normalizeSearchText(line.id).includes(nf) ||
                                  normalizeSearchText(line.name).includes(nf) ||
                                  normalizeSearchText(line.terminals[0]).includes(nf) ||
                                  normalizeSearchText(line.terminals[1]).includes(nf)
                                );
                              })
                              .map((line) => {
                              const isActive = visibleUnirLines.has(line.id);
                              const isSolo =
                                isActive && visibleUnirLines.size === 1;
                              const count = unirLineCounts[line.id] ?? 0;
                              const liveCount =
                                unirLiveCountsByLine?.[line.id] ?? 0;
                              return (
                                <button
                                  key={line.id}
                                  type="button"
                                  onClick={() => onFocusUnirLine(line.id)}
                                  aria-pressed={isActive}
                                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-all ${
                                    isSolo
                                      ? "bg-white shadow-xs ring-1 ring-emerald-300 dark:bg-slate-800 dark:ring-emerald-600"
                                      : isActive
                                        ? "bg-white/90 hover:bg-white dark:bg-slate-800/80 dark:hover:bg-slate-800"
                                        : "opacity-80 hover:bg-white/70 hover:opacity-100 dark:hover:bg-slate-800/50"
                                  }`}
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span
                                      className="flex h-5.5 min-w-[2.6rem] shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold"
                                      style={{
                                        backgroundColor: isActive || liveCount > 0
                                          ? line.color
                                          : "#94a3b8",
                                        color: isActive || liveCount > 0
                                          ? line.textColor
                                          : "#FFFFFF",
                                      }}
                                    >
                                      {line.id}
                                    </span>
                                    <span className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-200">
                                      {line.terminals[0]} – {line.terminals[1]}
                                    </span>
                                  </div>
                                  {liveCount > 0 ? (
                                    <span
                                      title={`${liveCount} autocarro(s) com GPS ao vivo`}
                                      className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-bold tabular-nums text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                    >
                                      <span className="h-1.5 w-1.5 rounded-full bg-[#009B77]" />
                                      {isActive && count > liveCount ? count : liveCount}
                                    </span>
                                  ) : (
                                    <span className="shrink-0 font-mono text-[10px] font-bold tabular-nums text-slate-500 dark:text-slate-400">
                                      {isActive ? count : ""}
                                    </span>
                                  )}
                                </button>
                              );
                            })
                          )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {mode === "stcp" && (
              <div className="border-t border-black/5 bg-slate-50/75 px-3.5 py-2 text-[10px] leading-snug text-slate-500 dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-400">
                Percursos e paragens · GTFS oficial STCP (16-12-2026)
              </div>
            )}
            {mode === "unir" && (
              <div className="border-t border-black/5 bg-slate-50/75 px-3.5 py-2 text-[10px] leading-snug text-slate-500 dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-400">
                Rede UNIR (AMP) · 5 lotes · GTFS &amp; GPS TML GO Hub
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
