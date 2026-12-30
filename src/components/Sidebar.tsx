"use client";

import {
  useEffect,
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
import { cpLineMap, cpLines, cpStationsWithSearch } from "@/lib/cp-engine";
import type { MetroLineAlert } from "@/lib/metro-alerts";
import {
  lineMap,
  lines,
  normalizeSearchText,
  stationsWithSearch,
} from "@/lib/metro-engine";
import LineThermometer from "@/components/LineThermometer";
import VehicleDetailView from "@/components/VehicleDetailView";
import type { BusLine, BusStopWithLines, BusVehicle, TransitMode } from "@/types/bus";
import type {
  ActiveCpTrain,
  CpLine,
  CpLineId,
  CpLiveDepartureStatus,
  CpStation,
} from "@/types/cp";
import type { ActiveTrain, LineId, MetroLine, Station } from "@/types/metro";
import { STCP_GROUPS, type StcpGroupId } from "@/types/stcp";
import { UNIR_GROUPS, type UnirGroupId } from "@/types/unir";

export type FavoriteKind = "stop" | "line";

export interface FavoriteEntry {
  id: string;
  mode: TransitMode;
  kind?: FavoriteKind;
  name: string;
  code?: string;
  color?: string;
  textColor?: string;
}

export type ActiveTab = TransitMode | "favorites";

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
  activeTab: ActiveTab;
  favListOpenNonce?: number;
  onChangeTab: (tab: ActiveTab) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSearchFocus: () => void;
  favorites: FavoriteEntry[];
  favoriteLineIds: Set<string>;
  favNetworkFilter: Set<TransitMode>;
  favSelectedLine: { mode: TransitMode; lineId: string } | null;
  onToggleFavNetwork: (net: TransitMode) => void;
  onResetFavFilters: () => void;
  onSelectFavLine: (mode: TransitMode, lineId: string) => void;
  onToggleLineFavorite: (
    operator: TransitMode,
    id: string,
    name: string,
    color?: string,
    textColor?: string
  ) => void;
  onRemoveFavorite: (fav: FavoriteEntry) => void;
  onPickFavorite: (fav: FavoriteEntry) => void;
  onChangeMode: (mode: TransitMode) => void;
  activeTrainCount: number;
  totalMetroActiveCount: number;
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
  totalCpActiveCount: number;
  activeCpTrains: ActiveCpTrain[];
  cpLineCounts: Record<CpLineId, number>;
  visibleCpLines: Set<CpLineId>;
  focusedCpLineId: CpLineId | null;
  onFocusCpLine: (lineId: CpLineId) => void;
  onClearFocusedCpLine: () => void;
  onFitCpLine: (lineId: CpLineId) => void;
  onResetCpLines: () => void;
  onPickCpStation: (station: CpStation) => void;
  onSelectCpStationById: (stationId: string) => void;
  onSelectCpTrain: (tripId: string) => void;
  selectedCpTrain: ActiveCpTrain | null;
  cpLiveStatus?: CpLiveDepartureStatus | null;
  metroLineAlerts?: MetroLineAlert[];
  stcpNetwork: BusNetwork<StcpGroupId> | null;
  stcpLoading: boolean;
  activeStcpCount: number;
  stcpLiveTotal: number;
  stcpLastLiveMs?: number;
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
  unirLastLiveMs?: number;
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
  cp: "CP",
};

export default function Sidebar({
  mode,
  activeTab,
  favListOpenNonce = 0,
  onChangeTab,
  searchInputRef,
  onSearchFocus,
  favorites,
  favoriteLineIds,
  favNetworkFilter,
  favSelectedLine,
  onToggleFavNetwork,
  onResetFavFilters,
  onSelectFavLine,
  onToggleLineFavorite,
  onRemoveFavorite,
  onPickFavorite,
  onChangeMode,
  activeTrainCount,
  totalMetroActiveCount,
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
  totalCpActiveCount,
  activeCpTrains,
  cpLineCounts,
  visibleCpLines,
  focusedCpLineId,
  onFocusCpLine,
  onClearFocusedCpLine,
  onFitCpLine,
  onResetCpLines,
  onPickCpStation,
  onSelectCpStationById,
  onSelectCpTrain,
  selectedCpTrain,
  cpLiveStatus = null,
  metroLineAlerts = [],
  stcpNetwork,
  stcpLoading,
  activeStcpCount,
  stcpLiveTotal,
  stcpLastLiveMs,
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
  unirLastLiveMs,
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

  useEffect(() => {
    if (favListOpenNonce > 0 && activeTab === "favorites") {
      setMobileOpen(true);
    }
  }, [favListOpenNonce, activeTab]);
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

    const cpItems: SearchOption[] = [];
    for (const line of cpLines) {
      if (
        normalizeSearchText(line.id).includes(q) ||
        normalizeSearchText(line.name).includes(q) ||
        normalizeSearchText(line.terminals[0]).includes(q) ||
        normalizeSearchText(line.terminals[1]).includes(q)
      ) {
        cpItems.push({
          key: `cp-l-${line.id}`,
          originMode: "cp",
          kind: "line",
          badgeText: line.shortName,
          badgeBg: line.color,
          badgeColor: line.textColor,
          isPill: true,
          title: `CP · ${line.name}`,
          subtitle: `${line.terminals[0]} – ${line.terminals[1]}`,
          onSelect: () => {
            if (mode !== "cp") onChangeMode("cp");
            onFocusCpLine(line.id);
          },
        });
      }
    }
    const matchedCpStations = cpStationsWithSearch
      .filter((s) => s.normName.includes(q))
      .slice(0, mode === "cp" ? 8 : 4);
    for (const st of matchedCpStations) {
      cpItems.push({
        key: `cp-s-${st.id}`,
        originMode: "cp",
        kind: "stop",
        badgeText: "CP",
        badgeBg: "#006A4E",
        badgeColor: "#FFFFFF",
        isPill: true,
        title: st.name,
        linePills: st.lines.map((lid) => {
          const line = cpLineMap.get(lid);
          return {
            id: lid,
            bg: line?.color ?? "#006A4E",
            fg: line?.textColor ?? "#FFFFFF",
          };
        }),
        onSelect: () => {
          if (mode !== "cp") onChangeMode("cp");
          onPickCpStation(st);
        },
      });
    }

    // Prioritize current active mode first
    const ordered: SearchOption[] =
      mode === "metro"
        ? [...metroItems, ...cpItems, ...stcpItems, ...unirItems]
        : mode === "cp"
          ? [...cpItems, ...metroItems, ...stcpItems, ...unirItems]
          : mode === "stcp"
            ? [...stcpItems, ...metroItems, ...cpItems, ...unirItems]
            : [...unirItems, ...metroItems, ...cpItems, ...stcpItems];

    return ordered.slice(0, 18);
  }, [
    query,
    mode,
    stcpNetwork,
    unirNetwork,
    onChangeMode,
    onFocusMetroLine,
    onPickStation,
    onFocusCpLine,
    onPickCpStation,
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
  const focusedCpLine: CpLine | null =
    mode === "cp" && focusedCpLineId
      ? cpLineMap.get(focusedCpLineId) ?? null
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
      selectedCpTrain ||
      activeBusVehicle ||
      focusedMetroLine ||
      focusedCpLine ||
      focusedStcpLine ||
      focusedUnirLine
  );

  const isFavTab = activeTab === "favorites";
  const allFavorites = favorites;
  const favLines = allFavorites.filter((f) => f.kind === "line");
  const favStops = allFavorites.filter((f) => (f.kind ?? "stop") === "stop");
  const filteredFavLines = favLines.filter((f) => favNetworkFilter.has(f.mode));
  const filteredFavStops = favStops.filter((f) => favNetworkFilter.has(f.mode));
  const allFavNetsSelected = favNetworkFilter.size === 4 && !favSelectedLine;
  const allCpVisible = visibleCpLines.size === cpLines.length;
  const stcpDisplayTotal =
    stcpLiveTotal > 0 ? stcpLiveTotal : activeStcpCount;
  const unirDisplayTotal =
    unirLiveTotal > 0 ? unirLiveTotal : activeUnirCount;
  const modeFavorites = favorites.filter(
    (f) => f.mode === mode && (f.kind ?? "stop") === "stop"
  );
  const logoSrc = isFavTab
    ? "/metroportologo.svg"
    : mode === "metro"
      ? "/metroportologo.svg"
      : mode === "cp"
        ? "/cp-logo.svg"
        : mode === "stcp"
          ? "/stcp-logo.svg"
          : "/unir-logo.png";

  const activeBusOp = activeBusVehicle?.operator ?? mode;
  const desktopBusLineMap =
    activeBusOp === "unir" ? unirNetwork?.lineMap : stcpNetwork?.lineMap;
  const desktopBusLastLiveMs =
    activeBusOp === "unir" ? unirLastLiveMs : stcpLastLiveMs;
  const desktopBusUpcoming =
    activeBusOp === "unir"
      ? unirNetwork?.getVehicleUpcomingStops
      : stcpNetwork?.getVehicleUpcomingStops;
  const desktopBusStopPick =
    activeBusOp === "unir" ? onPickUnirStopById : onPickStcpStopById;

  return (
    <aside
      className="pointer-events-none fixed inset-x-2.5 top-0 z-30 md:inset-x-auto md:top-4 md:left-4 md:w-[364px]"
      style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
    >
      <div
        className={`pointer-events-auto flex flex-col overflow-hidden rounded-2xl border border-black/6 bg-white/92 shadow-xl shadow-slate-900/8 backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/90 dark:shadow-black/45 ${
          hasDesktopDetail
            ? "md:h-[calc(100dvh-6.25rem)]"
            : "max-h-[calc(100dvh-6.25rem)]"
        }`}
      >
        {/* Desktop-only Vehicle Detail or Live Line Thermometer */}
        {selectedTrain || selectedCpTrain || activeBusVehicle ? (
          <div className="hidden h-full min-h-0 flex-col md:flex">
            <VehicleDetailView
              train={selectedTrain}
              cpTrain={selectedCpTrain}
              cpLiveStatus={cpLiveStatus}
              busVehicle={activeBusVehicle}
              busLineMap={desktopBusLineMap}
              lastLiveMs={desktopBusLastLiveMs}
              getBusUpcomingStops={desktopBusUpcoming}
              isFollowing={isFollowing}
              onToggleFollow={onToggleFollow}
              onShowFullLine={onShowFullLine}
              onBack={onBackFromVehicle}
              onSelectMetroStation={onSelectMetroStationById}
              onSelectCpStation={onSelectCpStationById}
              onSelectBusStop={desktopBusStopPick}
            />
          </div>
        ) : focusedMetroLine ? (
          <div className="hidden h-full min-h-0 flex-col md:flex">
            <LineThermometer
              metroLine={focusedMetroLine}
              metroTrains={activeTrains}
              metroAlerts={metroLineAlerts}
              isFavorite={favoriteLineIds.has(`metro:${focusedMetroLine.id}`)}
              onToggleFavorite={() =>
                onToggleLineFavorite(
                  "metro",
                  focusedMetroLine.id,
                  focusedMetroLine.name,
                  focusedMetroLine.color,
                  focusedMetroLine.textColor
                )
              }
              onBack={onClearFocusedMetroLine}
              onFitLine={() => onFitMetroLine(focusedMetroLine.id)}
              onSelectMetroStation={onSelectMetroStationById}
              onSelectMetroTrain={onSelectMetroTrain}
              onSwitchMetroLine={onFocusMetroLine}
            />
          </div>
        ) : focusedCpLine ? (
          <div className="hidden h-full min-h-0 flex-col md:flex">
            <LineThermometer
              cpLine={focusedCpLine}
              cpTrains={activeCpTrains}
              isFavorite={favoriteLineIds.has(`cp:${focusedCpLine.id}`)}
              onToggleFavorite={() =>
                onToggleLineFavorite(
                  "cp",
                  focusedCpLine.id,
                  focusedCpLine.name,
                  focusedCpLine.color,
                  focusedCpLine.textColor
                )
              }
              onBack={onClearFocusedCpLine}
              onFitLine={() => onFitCpLine(focusedCpLine.id)}
              onSelectCpStation={onSelectCpStationById}
              onSelectCpTrain={onSelectCpTrain}
              onSwitchCpLine={onFocusCpLine}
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
              isFavorite={favoriteLineIds.has(`stcp:${focusedStcpLine.id}`)}
              onToggleFavorite={() =>
                onToggleLineFavorite(
                  "stcp",
                  focusedStcpLine.id,
                  focusedStcpLine.name,
                  focusedStcpLine.color,
                  focusedStcpLine.textColor
                )
              }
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
              isFavorite={favoriteLineIds.has(`unir:${focusedUnirLine.id}`)}
              onToggleFavorite={() =>
                onToggleLineFavorite(
                  "unir",
                  focusedUnirLine.id,
                  focusedUnirLine.name,
                  focusedUnirLine.color,
                  focusedUnirLine.textColor
                )
              }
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
          {/* Header with dynamic operator logo (compact on mobile) */}
          <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1.5 md:gap-2.5 md:px-3.5 md:pt-3 md:pb-2.5">
            <div className="flex min-w-0 items-center gap-2 md:gap-2.5">
              <Image
                src={logoSrc}
                alt={isFavTab ? "Favoritos" : MODE_LABELS[mode]}
                width={mode === "metro" || isFavTab ? 36 : mode === "unir" ? 68 : 58}
                height={mode === "unir" && !isFavTab ? 28 : 36}
                unoptimized
                className={
                  mode === "metro" || isFavTab
                    ? "h-8 w-8 shrink-0 rounded-xl bg-white p-0.5 shadow-xs md:h-9 md:w-9"
                    : mode === "unir"
                      ? "h-6 w-auto shrink-0 object-contain md:h-7 dark:rounded-lg dark:bg-white/95 dark:px-1.5 dark:py-0.5"
                      : "h-6 w-auto shrink-0 object-contain md:h-7"
                }
              />
              <div className="min-w-0 leading-tight">
                <h1 className="truncate text-[13.5px] font-bold tracking-tight text-slate-900 md:text-[14.5px] dark:text-slate-100">
                  Transportes do Porto{" "}
                  <span
                    className={
                      !isFavTab && mode === "unir"
                        ? "font-medium text-[#009B77]"
                        : isFavTab
                          ? "font-medium text-amber-500"
                          : "font-medium text-sky-600 dark:text-sky-400"
                    }
                  >
                    — Live
                  </span>
                </h1>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-medium text-slate-500 md:text-[11px] dark:text-slate-400">
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span
                      className={`relative inline-flex h-2 w-2 rounded-full ${
                        isFavTab
                          ? "bg-amber-400"
                          : mode === "cp"
                            ? totalCpActiveCount > 0
                              ? "bg-[#006A4E]"
                              : "bg-slate-400"
                            : mode === "unir"
                              ? unirDisplayTotal > 0
                                ? "bg-[#009B77]"
                                : "bg-slate-400"
                              : mode === "stcp"
                                ? stcpDisplayTotal > 0
                                  ? "bg-emerald-500"
                                  : "bg-slate-400"
                                : totalMetroActiveCount > 0
                                  ? "bg-sky-500"
                                  : "bg-slate-400"
                      }`}
                    />
                  </span>
                  <span className="truncate tabular-nums">
                    {isFavTab
                      ? `Favoritos · ${allFavorites.length} ${allFavorites.length === 1 ? "guardado" : "guardados"}`
                      : mode === "metro"
                        ? `Metro · ${totalMetroActiveCount} metros ativos`
                        : mode === "cp"
                          ? `CP · ${totalCpActiveCount} comboios ativos`
                          : mode === "stcp"
                            ? `STCP · ${stcpDisplayTotal} autocarros ativos`
                            : `UNIR · ${unirDisplayTotal} autocarros ativos`}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? "Recolher painel" : "Abrir pesquisa e linhas"}
              className="flex h-8 shrink-0 items-center gap-1 rounded-xl border border-black/8 bg-slate-100/90 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-200/80 md:hidden dark:border-white/10 dark:bg-slate-800 dark:text-slate-200"
            >
              <span>{mobileOpen ? "Fechar" : isFavTab ? "Lista" : "Linhas"}</span>
              {mobileOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* 5-Tab Segmented Control: Metro | STCP | UNIR | CP | Favs */}
          <div className="px-2.5 pb-1.5 md:px-3 md:pb-2.5">
            <div
              className="grid grid-cols-5 gap-0.5 rounded-xl bg-slate-100/95 p-0.5 ring-1 ring-black/5 md:gap-1 md:p-1 dark:bg-slate-800/90 dark:ring-white/10"
              role="tablist"
              aria-label="Modo de transporte"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "metro"}
                onClick={() => {
                  onChangeMode("metro");
                  onChangeTab("metro");
                  setQuery("");
                  setMobileOpen(false);
                }}
                className={`flex h-8 items-center justify-center gap-1 rounded-lg text-[11px] font-bold transition-all md:h-9 md:gap-1.5 md:text-xs ${
                  activeTab === "metro"
                    ? "bg-white text-slate-900 shadow-sm ring-1 ring-black/6 dark:bg-slate-900 dark:text-slate-100 dark:ring-white/10"
                    : "text-slate-500 opacity-75 hover:text-slate-800 hover:opacity-100 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Image
                  src="/metroportologo.svg"
                  alt=""
                  width={15}
                  height={15}
                  unoptimized
                  className="h-3.5 w-3.5 rounded-sm bg-white p-[1px] md:h-4 md:w-4"
                />
                <span>Metro</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "stcp"}
                onClick={() => {
                  onChangeMode("stcp");
                  onChangeTab("stcp");
                  setQuery("");
                  setMobileOpen(false);
                }}
                className={`flex h-8 items-center justify-center gap-1 rounded-lg text-[11px] font-bold transition-all md:h-9 md:text-xs ${
                  activeTab === "stcp"
                    ? "bg-white text-slate-900 shadow-sm ring-1 ring-black/6 dark:bg-slate-900 dark:text-slate-100 dark:ring-white/10"
                    : "text-slate-500 opacity-75 hover:text-slate-800 hover:opacity-100 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                <Image
                  src="/stcp-logo.svg"
                  alt="STCP"
                  width={42}
                  height={16}
                  unoptimized
                  className="h-3.5 w-auto object-contain md:h-4"
                />
                <span className="sr-only">STCP</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "unir"}
                onClick={() => {
                  onChangeMode("unir");
                  onChangeTab("unir");
                  setQuery("");
                  setMobileOpen(false);
                }}
                className={`flex h-8 items-center justify-center gap-1 rounded-lg text-[11px] font-bold transition-all md:h-9 md:text-xs ${
                  activeTab === "unir"
                    ? "bg-white text-[#009B77] shadow-sm ring-1 ring-[#009B77]/35 dark:bg-slate-900 dark:text-emerald-400 dark:ring-emerald-500/40"
                    : "text-slate-500 opacity-75 hover:text-[#009B77] hover:opacity-100 dark:text-slate-400 dark:hover:text-emerald-400"
                }`}
              >
                <Image
                  src="/unir-logo.png"
                  alt="UNIR"
                  width={42}
                  height={17}
                  unoptimized
                  className="h-[15px] w-auto object-contain md:h-[17px] dark:rounded dark:bg-white/95 dark:px-1 dark:py-[1px]"
                />
                <span className="sr-only">UNIR</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "cp"}
                onClick={() => {
                  onChangeMode("cp");
                  onChangeTab("cp");
                  setQuery("");
                  setMobileOpen(false);
                }}
                className={`flex h-8 items-center justify-center gap-1 rounded-lg text-[11px] font-bold transition-all md:h-9 md:text-xs ${
                  activeTab === "cp"
                    ? "bg-white text-[#006A4E] shadow-sm ring-1 ring-[#006A4E]/35 dark:bg-slate-900 dark:text-emerald-400 dark:ring-emerald-500/40"
                    : "text-slate-500 opacity-75 hover:text-[#006A4E] hover:opacity-100 dark:text-slate-400 dark:hover:text-emerald-400"
                }`}
              >
                <Image
                  src="/cp-logo.svg"
                  alt=""
                  width={16}
                  height={16}
                  unoptimized
                  className="h-4 w-4 shrink-0 rounded-sm"
                />
                <span className="hidden sm:inline">CP</span>
                <span className="sr-only sm:hidden">CP</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isFavTab}
                onClick={() => {
                  onChangeTab("favorites");
                  setQuery("");
                  setMobileOpen(true);
                }}
                className={`flex h-8 items-center justify-center gap-1 rounded-lg text-[11px] font-bold transition-all md:h-9 md:text-xs ${
                  isFavTab
                    ? "bg-white text-amber-600 shadow-sm ring-1 ring-amber-400/40 dark:bg-slate-900 dark:text-amber-400 dark:ring-amber-500/40"
                    : "text-slate-500 opacity-75 hover:text-amber-600 hover:opacity-100 dark:text-slate-400 dark:hover:text-amber-400"
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isFavTab ? "fill-amber-400 text-amber-500" : ""
                  }`}
                />
                <span className="truncate">Favs</span>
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
              className={`no-scrollbar flex select-none touch-pan-x items-center gap-1.5 overflow-x-auto border-t border-black/5 px-3 py-1.5 md:hidden dark:border-white/10 ${
                isDraggingChips ? "cursor-grabbing" : "cursor-grab"
              }`}
            >
              {isFavTab ? (
                <>
                  <button
                    type="button"
                    onClick={onResetFavFilters}
                    className={`flex h-7 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[11px] font-bold transition-all active:scale-95 ${
                      allFavNetsSelected
                        ? "bg-amber-500 text-white shadow-xs"
                        : "bg-slate-100/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    Tudo
                  </button>
                  {(["metro", "stcp", "unir", "cp"] as const).map((net) => {
                    const active = favNetworkFilter.has(net) && !favSelectedLine;
                    const bg =
                      net === "cp"
                        ? "#006A4E"
                        : net === "unir"
                          ? "#009B77"
                          : net === "stcp"
                            ? "#0072CE"
                            : "#0f172a";
                    return (
                      <button
                        key={net}
                        type="button"
                        onClick={() => onToggleFavNetwork(net)}
                        className={`flex h-7 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[11px] font-bold transition-all active:scale-95 ${
                          active
                            ? "text-white shadow-xs"
                            : "bg-slate-100/80 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                        style={active ? { backgroundColor: bg } : undefined}
                      >
                        {MODE_LABELS[net]}
                      </button>
                    );
                  })}
                  {filteredFavLines.map((fav) => {
                    const isSelected =
                      favSelectedLine?.mode === fav.mode &&
                      favSelectedLine?.lineId === fav.id;
                    return (
                      <button
                        key={`chip-${fav.mode}-${fav.id}`}
                        type="button"
                        onClick={() => onSelectFavLine(fav.mode, fav.id)}
                        className={`flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[11px] font-bold transition-all active:scale-95 ${
                          isSelected
                            ? "shadow-xs ring-1 ring-black/15 dark:ring-white/25"
                            : "bg-slate-100/80 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        }`}
                        style={
                          isSelected
                            ? {
                                backgroundColor: fav.color ?? "#0072CE",
                                color: fav.textColor ?? "#FFFFFF",
                              }
                            : undefined
                        }
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: isSelected
                              ? fav.textColor ?? "#FFFFFF"
                              : fav.color ?? "#0072CE",
                          }}
                        />
                        {fav.id}
                      </button>
                    );
                  })}
                </>
              ) : mode === "cp" ? (
                cpLines.map((line) => {
                  const active = visibleCpLines.has(line.id);
                  return (
                    <button
                      key={line.id}
                      type="button"
                      onClick={() => onFocusCpLine(line.id)}
                      className={`flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[11px] font-bold transition-all active:scale-95 ${
                        active
                          ? "bg-white text-slate-900 shadow-xs ring-1 ring-black/10 dark:bg-slate-800 dark:text-slate-100 dark:ring-white/15"
                          : "bg-slate-100/70 text-slate-400 opacity-65 dark:bg-slate-800/60"
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: active ? line.color : "#94a3b8",
                        }}
                      />
                      <span>
                        {line.name.replace("Linha de ", "").replace("Linha do ", "")}
                      </span>
                    </button>
                  );
                })
              ) : mode === "metro"
                ? lines.map((line) => {
                    const active = visibleLines.has(line.id);
                    return (
                      <button
                        key={line.id}
                        type="button"
                        onClick={() => onFocusMetroLine(line.id)}
                        className={`flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-bold transition-all active:scale-95 ${
                          active
                            ? "bg-white text-slate-900 shadow-xs ring-1 ring-black/10 dark:bg-slate-800 dark:text-slate-100 dark:ring-white/15"
                            : "bg-slate-100/70 text-slate-400 opacity-65 dark:bg-slate-800/60"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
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
                  placeholder="Pesquisar estação, linha..."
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

            {/* Favorites quick strip inside operator tabs */}
            {!hasQuery && !isFavTab && modeFavorites.length > 0 && (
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
            {!hasQuery && !isFavTab && mode === "stcp" && visibleStcpLines.size === 0 && (
              <div className="mx-3.5 mb-2.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-3 py-2 text-[11.5px] leading-snug text-slate-500 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-400">
                Escolhe um grupo ou pesquisa uma linha/paragem para começar.
              </div>
            )}

            {/* Discrete clean-state or GTFS setup notice for UNIR */}
            {!hasQuery && !isFavTab && mode === "unir" && (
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

            {/* Favorites Quick Filter Bar */}
            {isFavTab && (
              <div className="flex flex-col gap-2 px-3.5 pb-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onResetFavFilters}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-all ${
                      allFavNetsSelected
                        ? "bg-amber-500 text-white shadow-xs"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    Tudo
                  </button>
                  {(["metro", "stcp", "unir", "cp"] as const).map((net) => {
                    const active = favNetworkFilter.has(net) && !favSelectedLine;
                    const bg =
                      net === "cp"
                        ? "#006A4E"
                        : net === "unir"
                          ? "#009B77"
                          : net === "stcp"
                            ? "#0072CE"
                            : "#0f172a";
                    return (
                      <button
                        key={net}
                        type="button"
                        onClick={() => onToggleFavNetwork(net)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-all ${
                          active
                            ? "text-white shadow-xs"
                            : "bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                        style={active ? { backgroundColor: bg } : undefined}
                      >
                        {MODE_LABELS[net]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Section header */}
            <div className="flex items-center justify-between px-3.5 pb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {isFavTab
                  ? `Os teus favoritos (${filteredFavLines.length + filteredFavStops.length})`
                  : mode === "metro"
                    ? "Linhas da rede"
                    : mode === "cp"
                      ? "Linhas Urbanos do Porto"
                      : mode === "stcp"
                        ? `Grupos STCP${stcpTotalLines > 0 ? ` (${stcpTotalLines} linhas)` : ""}`
                        : `Lotes UNIR${unirTotalLines > 0 ? ` (${unirTotalLines} linhas)` : " (5 lotes)"}`}
              </span>
              {!isFavTab && mode === "cp" && !allCpVisible && (
                <button
                  type="button"
                  onClick={onResetCpLines}
                  className="text-[11px] font-semibold text-[#006A4E] hover:underline dark:text-emerald-400"
                >
                  Mostrar todas
                </button>
              )}
              {!isFavTab && mode === "metro" && !allMetroVisible && (
                <button
                  type="button"
                  onClick={onResetLines}
                  className="text-[11px] font-semibold text-sky-600 hover:underline dark:text-sky-400"
                >
                  Mostrar todas
                </button>
              )}
              {!isFavTab && mode === "stcp" && visibleStcpLines.size > 0 && (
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
              {!isFavTab && mode === "unir" && visibleUnirLines.size > 0 && (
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

            {/* Scrollable lines / group accordions / favorites */}
            <div className="thin-scrollbar flex flex-1 flex-col gap-1.5 overflow-y-auto px-2.5 pb-3">
              {isFavTab ? (
                allFavorites.length === 0 ? (
                  <div className="mx-1 rounded-2xl border border-dashed border-amber-200/80 bg-amber-50/50 px-4 py-6 text-center dark:border-amber-800/50 dark:bg-amber-950/25">
                    <Star className="mx-auto mb-2 h-6 w-6 text-amber-400" />
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Ainda não tens favoritos
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                      Toca na estrela numa linha ou numa estação/paragem de
                      Metro, STCP ou UNIR para a veres aqui e no mapa.
                    </p>
                  </div>
                ) : filteredFavLines.length === 0 && filteredFavStops.length === 0 ? (
                  <div className="mx-1 rounded-xl bg-slate-50 px-3 py-5 text-center text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                    Sem favoritos nas redes selecionadas.
                  </div>
                ) : (
                  <>
                    {filteredFavLines.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Linhas favoritas
                        </div>
                        {filteredFavLines.map((fav) => {
                          const isSelected =
                            favSelectedLine?.mode === fav.mode &&
                            favSelectedLine?.lineId === fav.id;
                          const badgeColor =
                            fav.color ??
                            (fav.mode === "unir" ? "#009B77" : "#0072CE");
                          const badgeText = fav.textColor ?? "#FFFFFF";
                          return (
                            <div
                              key={`fav-line-${fav.mode}-${fav.id}`}
                              className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition-all ${
                                isSelected
                                  ? "bg-amber-50/90 shadow-xs ring-1 ring-amber-400/60 dark:bg-amber-950/40 dark:ring-amber-500/50"
                                  : "bg-white/85 ring-1 ring-black/6 hover:bg-white dark:bg-slate-800/80 dark:ring-white/10 dark:hover:bg-slate-800"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectFavLine(fav.mode, fav.id);
                                  setMobileOpen(false);
                                }}
                                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                              >
                                <span
                                  className={`flex h-6.5 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold shadow-xs ${
                                    fav.mode === "metro"
                                      ? "w-6.5"
                                      : "min-w-[2.4rem] px-2"
                                  }`}
                                  style={{
                                    backgroundColor: badgeColor,
                                    color: badgeText,
                                  }}
                                >
                                  {fav.id}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                      {fav.name}
                                    </span>
                                    <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[9px] font-bold uppercase text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                                      {MODE_LABELS[fav.mode]}
                                    </span>
                                  </div>
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => onRemoveFavorite(fav)}
                                aria-label="Remover dos favoritos"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/60"
                              >
                                <Star className="h-3.5 w-3.5 fill-amber-400" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {filteredFavStops.length > 0 && (
                      <div className="mt-1 flex flex-col gap-1">
                        <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Estações e paragens
                        </div>
                        {filteredFavStops.map((fav) => (
                          <div
                            key={`fav-stop-${fav.mode}-${fav.id}`}
                            className="flex items-center justify-between gap-2 rounded-xl bg-white/85 px-2.5 py-2 ring-1 ring-black/6 transition-colors hover:bg-white dark:bg-slate-800/80 dark:ring-white/10 dark:hover:bg-slate-800"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onPickFavorite(fav);
                                setMobileOpen(false);
                              }}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left"
                            >
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-white ${
                                  fav.mode === "cp"
                                    ? "bg-[#006A4E]"
                                    : fav.mode === "unir"
                                      ? "bg-[#009B77]"
                                      : fav.mode === "stcp"
                                        ? "bg-[#0072CE]"
                                        : "bg-slate-800 dark:bg-slate-600"
                                }`}
                              >
                                {MODE_LABELS[fav.mode]}
                              </span>
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  {fav.name}
                                </div>
                                {fav.code && (
                                  <div className="font-mono text-[10px] text-slate-400">
                                    {fav.code}
                                  </div>
                                )}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveFavorite(fav)}
                              aria-label="Remover dos favoritos"
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/60"
                            >
                              <Star className="h-3.5 w-3.5 fill-amber-400" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )
              ) : mode === "cp" ? (
                cpLines.map((line) => {
                  const isActive = visibleCpLines.has(line.id);
                  const isFav = favoriteLineIds.has(`cp:${line.id}`);
                  const count = cpLineCounts[line.id] ?? 0;
                  return (
                    <div
                      key={line.id}
                      className={`flex w-full items-center justify-between gap-1.5 rounded-xl px-2 py-1.5 transition-all ${
                        isActive
                          ? "bg-white/85 shadow-xs ring-1 ring-black/6 hover:bg-white dark:bg-slate-800/80 dark:ring-white/10 dark:hover:bg-slate-800"
                          : "opacity-50 hover:bg-slate-100/70 hover:opacity-85 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onFocusCpLine(line.id);
                          setMobileOpen(false);
                        }}
                        aria-pressed={isActive}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <span
                          className="flex h-7 min-w-[2.1rem] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold shadow-xs"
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
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                          {count}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleLineFavorite(
                              "cp",
                              line.id,
                              line.name,
                              line.color,
                              line.textColor
                            );
                          }}
                          aria-label={
                            isFav
                              ? `Remover ${line.name} dos favoritos`
                              : `Adicionar ${line.name} aos favoritos`
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-amber-50 hover:text-amber-500 dark:hover:bg-amber-950/50"
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              isFav ? "fill-amber-400 text-amber-500" : ""
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : mode === "metro" ? (
                lines.map((line) => {
                  const isActive = visibleLines.has(line.id);
                  const isFav = favoriteLineIds.has(`metro:${line.id}`);
                  const count = lineCounts[line.id] ?? 0;
                  return (
                    <div
                      key={line.id}
                      className={`flex w-full items-center justify-between gap-1.5 rounded-xl px-2 py-1.5 transition-all ${
                        isActive
                          ? "bg-white/85 shadow-xs ring-1 ring-black/6 hover:bg-white dark:bg-slate-800/80 dark:ring-white/10 dark:hover:bg-slate-800"
                          : "opacity-50 hover:bg-slate-100/70 hover:opacity-85 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onFocusMetroLine(line.id);
                          setMobileOpen(false);
                        }}
                        aria-pressed={isActive}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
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
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                          {count}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleLineFavorite(
                              "metro",
                              line.id,
                              line.name,
                              line.color,
                              line.textColor
                            );
                          }}
                          aria-label={
                            isFav
                              ? `Remover Linha ${line.id} dos favoritos`
                              : `Adicionar Linha ${line.id} aos favoritos`
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-amber-50 hover:text-amber-500 dark:hover:bg-amber-950/50"
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              isFav ? "fill-amber-400 text-amber-500" : ""
                            }`}
                          />
                        </button>
                      </div>
                    </div>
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
                              const isFav = favoriteLineIds.has(`stcp:${line.id}`);
                              const isSolo =
                                isActive && visibleStcpLines.size === 1;
                              const count = stcpLineCounts[line.id] ?? 0;
                              return (
                                <div
                                  key={line.id}
                                  className={`flex w-full items-center justify-between gap-1 rounded-lg px-2 py-1 transition-all ${
                                    isSolo
                                      ? "bg-white shadow-xs ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600"
                                      : isActive
                                        ? "bg-white/90 hover:bg-white dark:bg-slate-800/80 dark:hover:bg-slate-800"
                                        : "opacity-65 hover:bg-white/60 hover:opacity-95 dark:hover:bg-slate-800/50"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onFocusStcpLine(line.id);
                                      setMobileOpen(false);
                                    }}
                                    aria-pressed={isActive}
                                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                  >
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
                                  </button>
                                  <div className="flex shrink-0 items-center gap-0.5">
                                    {isActive && (
                                      <span className="font-mono text-[10px] font-bold tabular-nums text-slate-500 dark:text-slate-400">
                                        {count}
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onToggleLineFavorite(
                                          "stcp",
                                          line.id,
                                          line.name,
                                          line.color,
                                          line.textColor
                                        );
                                      }}
                                      aria-label={
                                        isFav
                                          ? `Remover STCP ${line.id} dos favoritos`
                                          : `Adicionar STCP ${line.id} aos favoritos`
                                      }
                                      className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-amber-50 hover:text-amber-500 dark:hover:bg-amber-950/50"
                                    >
                                      <Star
                                        className={`h-3 w-3 ${
                                          isFav
                                            ? "fill-amber-400 text-amber-500"
                                            : ""
                                        }`}
                                      />
                                    </button>
                                  </div>
                                </div>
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
                              const isFav = favoriteLineIds.has(`unir:${line.id}`);
                              const isSolo =
                                isActive && visibleUnirLines.size === 1;
                              const count = unirLineCounts[line.id] ?? 0;
                              const liveCount =
                                unirLiveCountsByLine?.[line.id] ?? 0;
                              return (
                                <div
                                  key={line.id}
                                  className={`flex w-full items-center justify-between gap-1 rounded-lg px-2 py-1 transition-all ${
                                    isSolo
                                      ? "bg-white shadow-xs ring-1 ring-emerald-300 dark:bg-slate-800 dark:ring-emerald-600"
                                      : isActive
                                        ? "bg-white/90 hover:bg-white dark:bg-slate-800/80 dark:hover:bg-slate-800"
                                        : "opacity-85 hover:bg-white/70 hover:opacity-100 dark:hover:bg-slate-800/50"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onFocusUnirLine(line.id);
                                      setMobileOpen(false);
                                    }}
                                    aria-pressed={isActive}
                                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                  >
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
                                  </button>
                                  <div className="flex shrink-0 items-center gap-0.5">
                                    {liveCount > 0 ? (
                                      <span
                                        title={`${liveCount} autocarro(s) com GPS ao vivo`}
                                        className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-bold tabular-nums text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                      >
                                        <span className="h-1.5 w-1.5 rounded-full bg-[#009B77]" />
                                        {isActive && count > liveCount ? count : liveCount}
                                      </span>
                                    ) : isActive ? (
                                      <span className="shrink-0 font-mono text-[10px] font-bold tabular-nums text-slate-500 dark:text-slate-400">
                                        {count}
                                      </span>
                                    ) : null}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onToggleLineFavorite(
                                          "unir",
                                          line.id,
                                          line.name,
                                          line.color,
                                          line.textColor
                                        );
                                      }}
                                      aria-label={
                                        isFav
                                          ? `Remover UNIR ${line.id} dos favoritos`
                                          : `Adicionar UNIR ${line.id} aos favoritos`
                                      }
                                      className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-amber-50 hover:text-amber-500 dark:hover:bg-amber-950/50"
                                    >
                                      <Star
                                        className={`h-3 w-3 ${
                                          isFav
                                            ? "fill-amber-400 text-amber-500"
                                            : ""
                                        }`}
                                      />
                                    </button>
                                  </div>
                                </div>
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

            {!isFavTab && mode === "cp" && (
              <div className="border-t border-black/5 bg-slate-50/75 px-3.5 py-2 text-[10px] leading-snug text-slate-500 dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-400">
                Urbanos do Porto · GTFS oficial CP (por horário)
              </div>
            )}
            {!isFavTab && mode === "stcp" && (
              <div className="border-t border-black/5 bg-slate-50/75 px-3.5 py-2 text-[10px] leading-snug text-slate-500 dark:border-white/10 dark:bg-slate-900/60 dark:text-slate-400">
                Percursos e paragens · GTFS oficial STCP (16-12-2026)
              </div>
            )}
            {!isFavTab && mode === "unir" && (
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
