"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Footprints,
  Link2,
  Loader2,
  MapPin,
  X,
} from "lucide-react";
import { useCopyLink } from "@/hooks/useCopyLink";
import Image from "next/image";
import type { BusNetwork } from "@/lib/bus-engine";
import {
  computeActiveCpTrains,
  cpLineMap,
  cpStationMap,
  cpStations,
  getCpLineBounds,
  getCpUpcomingDepartures,
} from "@/lib/cp-engine";
import {
  computeActiveTrains,
  formatDistance,
  getLineBounds,
  getLocalDaySeconds,
  getUpcomingDepartures,
  haversineMeters,
  lineMap,
  PORTO_CENTER,
  stationMap,
  stations,
} from "@/lib/metro-engine";
import { matchCpDepartureStatus } from "@/lib/cp-ip";
import type { MetroLineAlert } from "@/lib/metro-alerts";
import {
  ALL_CP_LINE_IDS,
  type ActiveCpTrain,
  type CpLineId,
  type CpLiveDepartureStatus,
  type CpStation,
  type CpStationLiveResponse,
} from "@/types/cp";
import { loadStcpNetwork } from "@/lib/stcp-loader";
import { loadUnirNetwork } from "@/lib/unir-loader";
import Sidebar, {
  type ActiveTab,
  type FavoriteEntry,
  type FavoriteKind,
} from "@/components/Sidebar";
import AboutModal from "@/components/AboutModal";
import BottomBar from "@/components/BottomBar";
import DetailPanel from "@/components/DetailPanel";
import NearbyModal, { type NearbyCandidate } from "@/components/NearbyModal";
import RoutePlannerModal from "@/components/RoutePlannerModal";
import {
  buildPlannedJourneyGeoJson,
  resolvePlannerStopByKey,
  type PlannedJourney,
  type PlannerStop,
} from "@/lib/route-planner";
import ServiceAlertBanner from "@/components/ServiceAlertBanner";
import SplashScreen from "@/components/SplashScreen";
import type { NetworkVisibility } from "@/lib/transit-3d-layer";
import type {
  BusDataSource,
  BusStopWithLines,
  BusVehicle,
  BusVehiclesApiResponse,
  RawLiveBusVehicle,
  TransitMode,
} from "@/types/bus";
import {
  ALL_LINE_IDS,
  type ActiveTrain,
  type FitBoundsRequest,
  type FlyToRequest,
  type LineId,
  type Station,
  type UserLocation,
} from "@/types/metro";
import { STCP_GROUP_MAP, type StcpGroupId } from "@/types/stcp";
import type { UnirGroupId } from "@/types/unir";

const MetroMap = dynamic(() => import("@/components/MetroMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#eef2f6] text-slate-600 dark:bg-slate-950 dark:text-slate-300">
      <Image
        src="/metroportologo.svg"
        alt="Transportes do Porto"
        width={48}
        height={48}
        unoptimized
        className="h-12 w-12 rounded-xl bg-white p-1 shadow-sm"
      />
      <div className="flex items-center gap-2 text-sm font-medium">
        <Loader2 className="h-4 w-4 animate-spin text-sky-600 dark:text-sky-400" />
        <span>A carregar mapa 3D…</span>
      </div>
    </div>
  ),
});

interface PendingUrlSelection {
  mode: "stcp" | "unir";
  line?: string;
  stop?: string;
}

const FAVORITES_KEY = "transportes_porto_favorites_v1";
const THEME_KEY = "transportes_porto_theme_v1";
const VISIT_COUNTED_KEY = "tp_visit_counted_v1";

function mergeFreshVehicles(
  cache: Map<string, { tsMs: number; seenAtMs: number; vehicle: RawLiveBusVehicle }>,
  incoming: RawLiveBusVehicle[],
  nowMs: number
): RawLiveBusVehicle[] {
  const maxStaleMs = 60_000;
  for (const v of incoming) {
    const parsedTs = v.observedAt ? Date.parse(v.observedAt) : NaN;
    const tsMs = Number.isNaN(parsedTs) ? nowMs : parsedTs;
    const existing = cache.get(v.id);
    // Strictly discard any older GPS position than what we already hold in memory
    if (existing && tsMs < existing.tsMs) {
      continue;
    }
    cache.set(v.id, { tsMs, seenAtMs: nowMs, vehicle: v });
  }
  for (const [id, entry] of cache.entries()) {
    if (nowMs - entry.seenAtMs > maxStaleMs) {
      cache.delete(id);
    }
  }
  return [...cache.values()].map((e) => e.vehicle);
}

export default function MetroApp() {
  const [mode, setMode] = useState<TransitMode>("metro");
  const [activeTab, setActiveTab] = useState<ActiveTab>("metro");
  const [favListOpenNonce, setFavListOpenNonce] = useState(0);
  const vehicleReturnContextRef = useRef<
    | { kind: "stop"; mode: TransitMode; id: string }
    | { kind: "line"; mode: TransitMode; lineId: string }
    | { kind: "favorites" }
    | { kind: "list" }
    | null
  >(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [mapReady, setMapReady] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const { copiedQuery: copiedRouteQuery, copyLink: copyRouteLink } = useCopyLink();
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [plannerInitialOrigin, setPlannerInitialOrigin] =
    useState<PlannerStop | null>(null);
  const [plannerInitialDest, setPlannerInitialDest] =
    useState<PlannerStop | null>(null);
  const [plannerAutoGpsNonce, setPlannerAutoGpsNonce] = useState(0);
  const [pendingRouteParams, setPendingRouteParams] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const [activePlannedJourney, setActivePlannedJourney] =
    useState<PlannedJourney | null>(null);
  const [journeyStepsOpen, setJourneyStepsOpen] = useState(false);
  const [alightAlert, setAlightAlert] = useState<{
    stages: {
      stopName: string;
      lat: number;
      lng: number;
      lineLabel: string;
      isTransfer: boolean;
    }[];
    stageIndex: number;
    distanceM: number | null;
    triggered: boolean;
  } | null>(null);
  const [visitCount, setVisitCount] = useState<number | null>(null);
  const [metroLineAlerts, setMetroLineAlerts] = useState<MetroLineAlert[]>([]);
  const [cpLiveItems, setCpLiveItems] = useState<CpLiveDepartureStatus[]>([]);
  const [favNetworkFilter, setFavNetworkFilter] = useState<Set<TransitMode>>(
    () => new Set(["metro", "stcp", "unir", "cp"])
  );
  const [favSelectedLine, setFavSelectedLine] = useState<{
    mode: TransitMode;
    lineId: string;
  } | null>(null);
  const [visibleLines, setVisibleLines] = useState<Set<LineId>>(
    () => new Set(ALL_LINE_IDS)
  );
  const [visibleCpLines, setVisibleCpLines] = useState<Set<CpLineId>>(
    () => new Set(ALL_CP_LINE_IDS)
  );
  // Both STCP and UNIR start completely clean with NO lines selected
  const [visibleStcpLines, setVisibleStcpLines] = useState<Set<string>>(
    () => new Set()
  );
  const [visibleUnirLines, setVisibleUnirLines] = useState<Set<string>>(
    () => new Set()
  );

  // Lazy-loaded bus networks (excluded from initial Metro bundle)
  const [stcpNetwork, setStcpNetwork] = useState<BusNetwork<StcpGroupId> | null>(
    null
  );
  const [stcpLoading, setStcpLoading] = useState(false);
  const [unirNetwork, setUnirNetwork] = useState<BusNetwork<UnirGroupId> | null>(
    null
  );
  const [unirLoading, setUnirLoading] = useState(false);

  const [liveStcpVehicles, setLiveStcpVehicles] = useState<RawLiveBusVehicle[]>(
    []
  );
  const [stcpFetchedAtMs, setStcpFetchedAtMs] = useState<number>(0);
  const [stcpLastLiveMs, setStcpLastLiveMs] = useState<number>(0);
  const [stcpApiFailed, setStcpApiFailed] = useState<boolean>(false);
  const [stcpApiSource, setStcpApiSource] =
    useState<BusDataSource>("schedule_sim");
  const [effectiveStcpSource, setEffectiveStcpSource] =
    useState<BusDataSource>("schedule_sim");

  const [liveUnirVehicles, setLiveUnirVehicles] = useState<RawLiveBusVehicle[]>(
    []
  );
  const [unirFetchedAtMs, setUnirFetchedAtMs] = useState<number>(0);
  const [unirLastLiveMs, setUnirLastLiveMs] = useState<number>(0);
  const [unirApiFailed, setUnirApiFailed] = useState<boolean>(false);
  const [unirApiSource, setUnirApiSource] =
    useState<BusDataSource>("schedule_sim");
  const [effectiveUnirSource, setEffectiveUnirSource] =
    useState<BusDataSource>("schedule_sim");

  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    null
  );
  const [selectedTrainId, setSelectedTrainId] = useState<string | null>(null);
  const [selectedCpStationId, setSelectedCpStationId] = useState<string | null>(
    null
  );
  const [selectedCpTrainId, setSelectedCpTrainId] = useState<string | null>(
    null
  );
  const [focusedCpLineId, setFocusedCpLineId] = useState<CpLineId | null>(null);
  const [activeCpTrains, setActiveCpTrains] = useState<ActiveCpTrain[]>([]);
  const [selectedStcpVehicleId, setSelectedStcpVehicleId] = useState<
    string | null
  >(null);
  const [selectedStcpStopId, setSelectedStcpStopId] = useState<string | null>(
    null
  );
  const [selectedStcpLineId, setSelectedStcpLineId] = useState<string | null>(
    null
  );
  const [selectedUnirVehicleId, setSelectedUnirVehicleId] = useState<
    string | null
  >(null);
  const [selectedUnirStopId, setSelectedUnirStopId] = useState<string | null>(
    null
  );
  const [selectedUnirLineId, setSelectedUnirLineId] = useState<string | null>(
    null
  );
  const [focusedMetroLineId, setFocusedMetroLineId] = useState<LineId | null>(
    null
  );
  const [followingVehicleId, setFollowingVehicleId] = useState<string | null>(
    null
  );

  const [locating, setLocating] = useState(false);
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const [nearbyCandidates, setNearbyCandidates] = useState<NearbyCandidate[]>(
    []
  );
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<FavoriteEntry[]>([]);

  const [is3D, setIs3D] = useState<boolean>(true);
  const [simClockSec, setSimClockSec] = useState<number | null>(null);
  const [activeTrains, setActiveTrains] = useState<ActiveTrain[]>([]);
  const [activeStcpVehicles, setActiveStcpVehicles] = useState<BusVehicle[]>(
    []
  );
  const [activeUnirVehicles, setActiveUnirVehicles] = useState<BusVehicle[]>(
    []
  );
  const [flyToRequest, setFlyToRequest] = useState<FlyToRequest | null>(null);
  const [fitBoundsRequest, setFitBoundsRequest] =
    useState<FitBoundsRequest | null>(null);

  const flyNonceRef = useRef(0);
  const fitNonceRef = useRef(0);
  const urlHydratedRef = useRef(false);
  const pendingUrlRef = useRef<PendingUrlSelection | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const stcpLatestByIdRef = useRef<
    Map<string, { tsMs: number; seenAtMs: number; vehicle: RawLiveBusVehicle }>
  >(new Map());
  const unirLatestByIdRef = useRef<
    Map<string, { tsMs: number; seenAtMs: number; vehicle: RawLiveBusVehicle }>
  >(new Map());

  const ensureStcpLoaded = useCallback(() => {
    if (stcpNetwork || stcpLoading) return;
    setStcpLoading(true);
    loadStcpNetwork()
      .then((net) => setStcpNetwork(net))
      .catch(() => {})
      .finally(() => setStcpLoading(false));
  }, [stcpNetwork, stcpLoading]);

  const ensureUnirLoaded = useCallback(() => {
    if (unirNetwork || unirLoading) return;
    setUnirLoading(true);
    loadUnirNetwork()
      .then((net) => setUnirNetwork(net))
      .catch(() => {})
      .finally(() => setUnirLoading(false));
  }, [unirNetwork, unirLoading]);

  const triggerFlyTo = useCallback(
    (
      lng: number,
      lat: number,
      zoom?: number,
      offsetForSheet = false,
      pitch?: number,
      bearing?: number
    ) => {
      flyNonceRef.current += 1;
      setFlyToRequest({
        lng,
        lat,
        zoom,
        offsetForSheet,
        pitch,
        bearing,
        nonce: flyNonceRef.current,
      });
    },
    []
  );

  const triggerFitBounds = useCallback(
    (bounds: [[number, number], [number, number]] | null) => {
      if (!bounds) return;
      fitNonceRef.current += 1;
      setFitBoundsRequest({ bounds, nonce: fitNonceRef.current });
    },
    []
  );

  // Initial client hydration: clock, favorites, theme, SW, and URL query params
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setSimClockSec(getLocalDaySeconds());

      try {
        const rawFav = localStorage.getItem(FAVORITES_KEY);
        if (rawFav) {
          const parsed = JSON.parse(rawFav) as FavoriteEntry[];
          if (Array.isArray(parsed)) setFavorites(parsed);
        }
      } catch {
        // Ignore storage errors
      }

      try {
        const storedTheme = localStorage.getItem(THEME_KEY);
        const preferredDark = storedTheme === "dark";
        if (preferredDark) {
          setTheme("dark");
          document.documentElement.classList.add("dark");
        } else {
          setTheme("light");
          document.documentElement.classList.remove("dark");
        }
      } catch {
        // Ignore theme storage errors
      }

      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
      }

      // Public visitor counter (increment once per browser session)
      try {
        const alreadyCounted = sessionStorage.getItem(VISIT_COUNTED_KEY) === "1";
        fetch("/api/visits", {
          method: alreadyCounted ? "GET" : "POST",
          cache: "no-store",
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { count?: number } | null) => {
            if (data && typeof data.count === "number") {
              setVisitCount(data.count);
              if (!alreadyCounted) {
                sessionStorage.setItem(VISIT_COUNTED_KEY, "1");
              }
            }
          })
          .catch(() => {});
      } catch {
        // Ignore storage / network errors
      }

      try {
        const params = new URLSearchParams(window.location.search);
        const fromParam = params.get("from")?.trim();
        const toParam = params.get("to")?.trim();
        if (fromParam && toParam) {
          setPendingRouteParams({ from: fromParam, to: toParam });
          if (fromParam.startsWith("stcp:") || toParam.startsWith("stcp:")) {
            ensureStcpLoaded();
          }
          if (fromParam.startsWith("unir:") || toParam.startsWith("unir:")) {
            ensureUnirLoaded();
          }
        }
        const modeParam = params.get("mode")?.toLowerCase();
        const lineParam = params.get("line")?.trim();
        const stationParam = params.get("station")?.trim();
        const stopParam = params.get("stop")?.trim();

        if (modeParam === "cp") {
          setMode("cp");
          setActiveTab("cp");
          if (stationParam) {
            const lower = stationParam.toLowerCase();
            const st =
              cpStationMap.get(stationParam) ??
              cpStations.find(
                (s) =>
                  s.id.toLowerCase() === lower ||
                  s.name.toLowerCase() === lower
              );
            if (st) {
              setSelectedCpStationId(st.id);
              triggerFlyTo(st.lng, st.lat, 13.8, true);
            }
          } else if (lineParam) {
            const upper = lineParam.toUpperCase() as CpLineId;
            if (ALL_CP_LINE_IDS.includes(upper)) {
              setFocusedCpLineId(upper);
              setVisibleCpLines(new Set([upper]));
              triggerFitBounds(getCpLineBounds(upper));
            }
          }
        } else if (modeParam === "unir") {
          setMode("unir");
          ensureUnirLoaded();
          if (lineParam || stopParam) {
            pendingUrlRef.current = {
              mode: "unir",
              line: lineParam,
              stop: stopParam,
            };
          }
        } else if (modeParam === "stcp" || stopParam) {
          setMode("stcp");
          ensureStcpLoaded();
          if (lineParam || stopParam) {
            pendingUrlRef.current = {
              mode: "stcp",
              line: lineParam,
              stop: stopParam,
            };
          }
        } else if (modeParam === "metro" || stationParam || lineParam) {
          setMode("metro");
          if (stationParam) {
            const lower = stationParam.toLowerCase();
            const st =
              stationMap.get(stationParam) ??
              stations.find(
                (s) =>
                  s.id.toLowerCase() === lower ||
                  s.name.toLowerCase() === lower
              );
            if (st) {
              setSelectedStationId(st.id);
              setVisibleLines((prev) => {
                if (st.lines.some((l) => prev.has(l))) return prev;
                const next = new Set(prev);
                st.lines.forEach((l) => next.add(l));
                return next;
              });
              triggerFlyTo(st.lng, st.lat, 14.3, true);
              // Preload STCP/UNIR gently for intermodal panel
              ensureStcpLoaded();
              ensureUnirLoaded();
            }
          } else if (lineParam) {
            const upper = lineParam.toUpperCase() as LineId;
            if (ALL_LINE_IDS.includes(upper)) {
              setFocusedMetroLineId(upper);
              setVisibleLines(new Set([upper]));
              triggerFitBounds(getLineBounds(upper));
            }
          }
        }
      } catch {
        // Ignore URL parsing errors
      }
      urlHydratedRef.current = true;
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerFlyTo, triggerFitBounds]);

  // Apply pending STCP URL deep-link once STCP dataset finishes loading
  useEffect(() => {
    const pending = pendingUrlRef.current;
    if (!stcpNetwork || !pending || pending.mode !== "stcp") return;
    pendingUrlRef.current = null;
    if (pending.stop) {
      const upper = pending.stop.toUpperCase();
      const found = stcpNetwork.allStops.find(
        (s) => s.code.toUpperCase() === upper || s.id === pending.stop
      );
      if (found) {
        setSelectedStcpStopId(found.id);
        setVisibleStcpLines(new Set(found.lines));
        triggerFlyTo(found.lng, found.lat, 14.6, true);
      }
    } else if (pending.line) {
      const line = stcpNetwork.lineMap.get(pending.line.toUpperCase());
      if (line) {
        setSelectedStcpLineId(line.id);
        setVisibleStcpLines(new Set([line.id]));
        triggerFitBounds(stcpNetwork.getLineBounds(line.id));
      }
    }
  }, [stcpNetwork, triggerFlyTo, triggerFitBounds]);

  // Apply pending UNIR URL deep-link once UNIR dataset finishes loading
  useEffect(() => {
    const pending = pendingUrlRef.current;
    if (!unirNetwork || !pending || pending.mode !== "unir") return;
    pendingUrlRef.current = null;
    if (pending.stop) {
      const upper = pending.stop.toUpperCase();
      const found = unirNetwork.allStops.find(
        (s) => s.code.toUpperCase() === upper || s.id === pending.stop
      );
      if (found) {
        setSelectedUnirStopId(found.id);
        setVisibleUnirLines(new Set(found.lines));
        triggerFlyTo(found.lng, found.lat, 14.3, true);
      }
    } else if (pending.line) {
      const line = unirNetwork.lineMap.get(pending.line.toUpperCase());
      if (line) {
        setSelectedUnirLineId(line.id);
        setVisibleUnirLines(new Set([line.id]));
        triggerFitBounds(unirNetwork.getLineBounds(line.id));
      }
    }
  }, [unirNetwork, triggerFlyTo, triggerFitBounds]);

  // Lazy-load bus datasets when switching mode or opening a Metro station (for intermodal links)
  useEffect(() => {
    let cancelled = false;
    if (mode === "stcp" && !stcpNetwork) {
      loadStcpNetwork()
        .then((net) => {
          if (!cancelled) setStcpNetwork(net);
        })
        .catch(() => {});
    }
    if (mode === "unir" && !unirNetwork) {
      loadUnirNetwork()
        .then((net) => {
          if (!cancelled) setUnirNetwork(net);
        })
        .catch(() => {});
    }
    if (activeTab === "favorites") {
      if (!stcpNetwork) {
        loadStcpNetwork()
          .then((net) => {
            if (!cancelled) setStcpNetwork(net);
          })
          .catch(() => {});
      }
      if (!unirNetwork) {
        loadUnirNetwork()
          .then((net) => {
            if (!cancelled) setUnirNetwork(net);
          })
          .catch(() => {});
      }
    }
    return () => {
      cancelled = true;
    };
  }, [mode, activeTab, stcpNetwork, unirNetwork]);

  useEffect(() => {
    if (!selectedStationId) return;
    let cancelled = false;
    if (!stcpNetwork) {
      loadStcpNetwork()
        .then((net) => {
          if (!cancelled) setStcpNetwork(net);
        })
        .catch(() => {});
    }
    if (!unirNetwork) {
      loadUnirNetwork()
        .then((net) => {
          if (!cancelled) setUnirNetwork(net);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [selectedStationId, stcpNetwork, unirNetwork]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      if (typeof document !== "undefined") {
        document.documentElement.classList.toggle("dark", next === "dark");
      }
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const favoriteIds = useMemo(
    () =>
      new Set(
        favorites
          .filter((f) => f.mode === mode && (f.kind ?? "stop") === "stop")
          .map((f) => f.id)
      ),
    [favorites, mode]
  );

  const favoriteLineIds = useMemo(
    () =>
      new Set(
        favorites
          .filter((f) => f.kind === "line")
          .map((f) => `${f.mode}:${f.id}`)
      ),
    [favorites]
  );

  const persistFavorites = (next: FavoriteEntry[]) => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleFavorite = useCallback(
    (id: string, name: string, code?: string) => {
      setFavorites((prev) => {
        const exists = prev.some(
          (f) => f.mode === mode && (f.kind ?? "stop") === "stop" && f.id === id
        );
        const next = exists
          ? prev.filter(
              (f) =>
                !(
                  f.mode === mode &&
                  (f.kind ?? "stop") === "stop" &&
                  f.id === id
                )
            )
          : [{ id, mode, kind: "stop" as FavoriteKind, name, code }, ...prev];
        persistFavorites(next);
        return next;
      });
    },
    [mode]
  );

  const handleToggleLineFavorite = useCallback(
    (
      operator: TransitMode,
      id: string,
      name: string,
      color?: string,
      textColor?: string
    ) => {
      setFavorites((prev) => {
        const exists = prev.some(
          (f) => f.mode === operator && f.kind === "line" && f.id === id
        );
        const next = exists
          ? prev.filter(
              (f) => !(f.mode === operator && f.kind === "line" && f.id === id)
            )
          : [
              {
                id,
                mode: operator,
                kind: "line" as FavoriteKind,
                name,
                color,
                textColor,
              },
              ...prev,
            ];
        persistFavorites(next);
        return next;
      });
    },
    []
  );

  const handleRemoveFavorite = useCallback((fav: FavoriteEntry) => {
    const kind = fav.kind ?? "stop";
    setFavorites((prev) => {
      const next = prev.filter(
        (f) =>
          !(f.mode === fav.mode && (f.kind ?? "stop") === kind && f.id === fav.id)
      );
      persistFavorites(next);
      return next;
    });
    setFavSelectedLine((cur) =>
      kind === "line" && cur?.mode === fav.mode && cur.lineId === fav.id
        ? null
        : cur
    );
  }, []);

  const handleToggleFavNetwork = useCallback((net: TransitMode) => {
    setFavSelectedLine(null);
    setFavNetworkFilter((prev) => {
      const next = new Set(prev);
      if (next.has(net)) {
        if (next.size > 1) next.delete(net);
      } else {
        next.add(net);
      }
      return next;
    });
  }, []);

  const handleResetFavFilters = useCallback(() => {
    setFavSelectedLine(null);
    setFavNetworkFilter(new Set(["metro", "stcp", "unir", "cp"]));
  }, []);

  const handleSelectFavLine = useCallback(
    (op: TransitMode, lineId: string) => {
      setFavSelectedLine((cur) => {
        if (cur && cur.mode === op && cur.lineId === lineId) return null;
        if (op === "metro") {
          triggerFitBounds(getLineBounds(lineId as LineId));
        } else if (op === "cp") {
          triggerFitBounds(getCpLineBounds(lineId as CpLineId));
        } else if (op === "stcp") {
          triggerFitBounds(stcpNetwork?.getLineBounds(lineId) ?? null);
        } else {
          triggerFitBounds(unirNetwork?.getLineBounds(lineId) ?? null);
        }
        return { mode: op, lineId };
      });
    },
    [stcpNetwork, unirNetwork, triggerFitBounds]
  );

  // Poll /api/stcp/vehicles whenever in STCP mode or Favorites tab (3s active, 15s idle so header always has real count)
  const stcpHasActive =
    visibleStcpLines.size > 0 || Boolean(selectedStcpStopId);
  const stcpPollNeeded = mode === "stcp" || activeTab === "favorites";
  const stcpPollIntervalMs =
    stcpHasActive || activeTab === "favorites" ? 3_000 : 15_000;

  useEffect(() => {
    if (!stcpPollNeeded) return;
    let cancelled = false;

    const fetchStcp = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch("/api/stcp/vehicles", { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) {
            setStcpApiFailed(true);
            setStcpApiSource("schedule_sim");
            setLiveStcpVehicles([]);
          }
          return;
        }
        const data = (await res.json()) as BusVehiclesApiResponse;
        if (cancelled) return;
        if (
          data.source === "live_gps" &&
          Array.isArray(data.vehicles) &&
          data.vehicles.length > 0
        ) {
          const nowMs = Date.now();
          const parsedMs = Date.parse(data.fetchedAt);
          const effectiveLiveMs = Number.isNaN(parsedMs) ? nowMs : parsedMs;
          const merged = mergeFreshVehicles(
            stcpLatestByIdRef.current,
            data.vehicles,
            nowMs
          );
          setStcpApiSource("live_gps");
          setStcpFetchedAtMs(nowMs);
          setStcpLastLiveMs(effectiveLiveMs);
          setStcpApiFailed(Boolean(data.stale));
          setLiveStcpVehicles(merged);
        } else {
          setStcpApiFailed(true);
          setStcpApiSource("schedule_sim");
          setLiveStcpVehicles([]);
        }
      } catch {
        if (!cancelled) {
          setStcpApiFailed(true);
          setStcpApiSource("schedule_sim");
          setLiveStcpVehicles([]);
        }
      }
    };

    const handleVisibility = () => {
      if (!document.hidden) fetchStcp();
    };

    fetchStcp();
    const interval = setInterval(fetchStcp, stcpPollIntervalMs);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [stcpPollNeeded, stcpPollIntervalMs]);

  // Poll /api/unir/vehicles whenever in UNIR mode or Favorites tab (3s active, 15s idle)
  const unirHasActive =
    visibleUnirLines.size > 0 || Boolean(selectedUnirStopId);
  const unirPollNeeded = mode === "unir" || activeTab === "favorites";
  const unirPollIntervalMs =
    unirHasActive || activeTab === "favorites" ? 3_000 : 15_000;

  useEffect(() => {
    if (!unirPollNeeded) return;
    let cancelled = false;

    const fetchUnir = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch("/api/unir/vehicles", { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) {
            setUnirApiFailed(true);
            setUnirApiSource("schedule_sim");
            setLiveUnirVehicles([]);
          }
          return;
        }
        const data = (await res.json()) as BusVehiclesApiResponse;
        if (cancelled) return;
        if (
          data.source === "live_gps" &&
          Array.isArray(data.vehicles) &&
          data.vehicles.length > 0
        ) {
          const nowMs = Date.now();
          const parsedMs = Date.parse(data.fetchedAt);
          const effectiveLiveMs = Number.isNaN(parsedMs) ? nowMs : parsedMs;
          const merged = mergeFreshVehicles(
            unirLatestByIdRef.current,
            data.vehicles,
            nowMs
          );
          setUnirApiSource("live_gps");
          setUnirFetchedAtMs(nowMs);
          setUnirLastLiveMs(effectiveLiveMs);
          setUnirApiFailed(Boolean(data.stale));
          setLiveUnirVehicles(merged);
        } else {
          setUnirApiFailed(true);
          setUnirApiSource("schedule_sim");
          setLiveUnirVehicles([]);
        }
      } catch {
        if (!cancelled) {
          setUnirApiFailed(true);
          setUnirApiSource("schedule_sim");
          setLiveUnirVehicles([]);
        }
      }
    };

    const handleVisibility = () => {
      if (!document.hidden) fetchUnir();
    };

    fetchUnir();
    const interval = setInterval(fetchUnir, unirPollIntervalMs);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [unirPollNeeded, unirPollIntervalMs]);

  // Fetch Metro do Porto line disruption alerts every 3 minutes
  useEffect(() => {
    let cancelled = false;
    const loadAlerts = async () => {
      try {
        const res = await fetch("/api/metro/alerts", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { alerts?: MetroLineAlert[] };
        if (!cancelled && Array.isArray(data.alerts)) {
          setMetroLineAlerts(data.alerts);
        }
      } catch {
        // Silent fallback: keep existing alerts or empty list
      }
    };
    loadAlerts();
    const interval = setInterval(loadAlerts, 3 * 60_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  const unirLiveCountsByLine = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const v of liveUnirVehicles) {
      counts[v.lineId] = (counts[v.lineId] ?? 0) + 1;
    }
    return counts;
  }, [liveUnirVehicles]);

  const showGeoNotice = useCallback((msg: string) => {
    setGeoNotice(msg);
    setTimeout(() => {
      setGeoNotice((cur) => (cur === msg ? null : cur));
    }, 4000);
  }, []);

  const clearAllSelections = useCallback(() => {
    setSelectedStationId(null);
    setSelectedTrainId(null);
    setSelectedCpStationId(null);
    setSelectedCpTrainId(null);
    setSelectedStcpVehicleId(null);
    setSelectedStcpStopId(null);
    setSelectedUnirVehicleId(null);
    setSelectedUnirStopId(null);
    setFollowingVehicleId(null);
  }, []);

  // Global keyboard shortcuts: `/` focuses search, `Escape` closes panels/modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if (e.key === "/" && !inInput) {
        e.preventDefault();
        ensureStcpLoaded();
        ensureUnirLoaded();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape" && !inInput) {
        if (nearbyCandidates.length > 0) setNearbyCandidates([]);
        else clearAllSelections();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    clearAllSelections,
    nearbyCandidates.length,
    ensureStcpLoaded,
    ensureUnirLoaded,
  ]);

  const handleStopFollowing = useCallback(() => {
    setFollowingVehicleId(null);
  }, []);

  const handleTick = useCallback((simSec: number, trains: ActiveTrain[]) => {
    setSimClockSec(simSec);
    setActiveTrains(trains);
  }, []);

  const handleCpTick = useCallback((simSec: number, trains: ActiveCpTrain[]) => {
    setSimClockSec(simSec);
    setActiveCpTrains(trains);
  }, []);

  const handleStcpTick = useCallback(
    (simSec: number, vehicles: BusVehicle[], effSource: BusDataSource) => {
      setSimClockSec(simSec);
      setActiveStcpVehicles(vehicles);
      setEffectiveStcpSource(effSource);
    },
    []
  );

  const handleUnirTick = useCallback(
    (simSec: number, vehicles: BusVehicle[], effSource: BusDataSource) => {
      setSimClockSec(simSec);
      setActiveUnirVehicles(vehicles);
      setEffectiveUnirSource(effSource);
    },
    []
  );

  const handleChangeTab = useCallback(
    (nextTab: ActiveTab) => {
      setActiveTab(nextTab);
      if (nextTab === "favorites") {
        clearAllSelections();
        setFocusedMetroLineId(null);
        setFocusedCpLineId(null);
        setSelectedStcpLineId(null);
        setSelectedUnirLineId(null);
        setNearbyCandidates([]);
        ensureStcpLoaded();
        ensureUnirLoaded();
      }
    },
    [clearAllSelections, ensureStcpLoaded, ensureUnirLoaded]
  );

  const handleChangeMode = useCallback(
    (nextMode: TransitMode) => {
      setMode(nextMode);
      setActiveTab(nextMode);
      clearAllSelections();
      setFocusedMetroLineId(null);
      setFocusedCpLineId(null);
      setSelectedStcpLineId(null);
      setSelectedUnirLineId(null);
      setNearbyCandidates([]);
      if (nextMode === "stcp") ensureStcpLoaded();
      if (nextMode === "unir") ensureUnirLoaded();
    },
    [clearAllSelections, ensureStcpLoaded, ensureUnirLoaded]
  );

  const handleSearchFocus = useCallback(() => {
    ensureStcpLoaded();
    ensureUnirLoaded();
  }, [ensureStcpLoaded, ensureUnirLoaded]);

  // Metro line handlers
  const handleFocusMetroLine = useCallback(
    (lineId: LineId) => {
      clearAllSelections();
      setSelectedStcpLineId(null);
      setSelectedUnirLineId(null);
      setFocusedMetroLineId(lineId);
      setVisibleLines(new Set([lineId]));
      triggerFitBounds(getLineBounds(lineId));
    },
    [clearAllSelections, triggerFitBounds]
  );

  const handleClearFocusedMetroLine = useCallback(() => {
    setFocusedMetroLineId(null);
    setSelectedTrainId(null);
    setFollowingVehicleId(null);
    setVisibleLines(new Set(ALL_LINE_IDS));
  }, []);

  const handleFitMetroLine = useCallback(
    (lineId: LineId) => {
      setFollowingVehicleId(null);
      triggerFitBounds(getLineBounds(lineId));
    },
    [triggerFitBounds]
  );

  const handleResetLines = useCallback(() => {
    setFocusedMetroLineId(null);
    setVisibleLines(new Set(ALL_LINE_IDS));
  }, []);

  // CP line/station/train handlers
  const handleFocusCpLine = useCallback(
    (lineId: CpLineId) => {
      clearAllSelections();
      setFocusedMetroLineId(null);
      setSelectedStcpLineId(null);
      setSelectedUnirLineId(null);
      setFocusedCpLineId(lineId);
      setVisibleCpLines(new Set([lineId]));
      triggerFitBounds(getCpLineBounds(lineId));
    },
    [clearAllSelections, triggerFitBounds]
  );

  const handleClearFocusedCpLine = useCallback(() => {
    setFocusedCpLineId(null);
    setSelectedCpTrainId(null);
    setFollowingVehicleId(null);
    setVisibleCpLines(new Set(ALL_CP_LINE_IDS));
  }, []);

  const handleFitCpLine = useCallback(
    (lineId: CpLineId) => {
      setFollowingVehicleId(null);
      triggerFitBounds(getCpLineBounds(lineId));
    },
    [triggerFitBounds]
  );

  const handleResetCpLines = useCallback(() => {
    setFocusedCpLineId(null);
    setVisibleCpLines(new Set(ALL_CP_LINE_IDS));
  }, []);

  const handleSelectCpStation = useCallback(
    (stationId: string) => {
      const st = cpStationMap.get(stationId);
      clearAllSelections();
      setMode("cp");
      setSelectedCpStationId(stationId);
      if (st) {
        setVisibleCpLines((prev) => {
          if (st.lines.some((l) => prev.has(l))) return prev;
          const next = new Set(prev);
          st.lines.forEach((l) => next.add(l));
          return next;
        });
        if (typeof window !== "undefined" && window.innerWidth < 768) {
          triggerFlyTo(st.lng, st.lat, undefined, true);
        }
      }
    },
    [clearAllSelections, triggerFlyTo]
  );

  const handlePickCpStation = useCallback(
    (station: CpStation) => {
      handleSelectCpStation(station.id);
      triggerFlyTo(station.lng, station.lat, 13.8, true);
    },
    [handleSelectCpStation, triggerFlyTo]
  );

  const captureVehicleReturnContext = useCallback(() => {
    if (selectedStationId) {
      vehicleReturnContextRef.current = {
        kind: "stop",
        mode: "metro",
        id: selectedStationId,
      };
    } else if (selectedCpStationId) {
      vehicleReturnContextRef.current = {
        kind: "stop",
        mode: "cp",
        id: selectedCpStationId,
      };
    } else if (selectedStcpStopId) {
      vehicleReturnContextRef.current = {
        kind: "stop",
        mode: "stcp",
        id: selectedStcpStopId,
      };
    } else if (selectedUnirStopId) {
      vehicleReturnContextRef.current = {
        kind: "stop",
        mode: "unir",
        id: selectedUnirStopId,
      };
    } else if (focusedMetroLineId) {
      vehicleReturnContextRef.current = {
        kind: "line",
        mode: "metro",
        lineId: focusedMetroLineId,
      };
    } else if (focusedCpLineId) {
      vehicleReturnContextRef.current = {
        kind: "line",
        mode: "cp",
        lineId: focusedCpLineId,
      };
    } else if (selectedStcpLineId) {
      vehicleReturnContextRef.current = {
        kind: "line",
        mode: "stcp",
        lineId: selectedStcpLineId,
      };
    } else if (selectedUnirLineId) {
      vehicleReturnContextRef.current = {
        kind: "line",
        mode: "unir",
        lineId: selectedUnirLineId,
      };
    } else if (activeTab === "favorites") {
      vehicleReturnContextRef.current = { kind: "favorites" };
    } else {
      vehicleReturnContextRef.current = { kind: "list" };
    }
  }, [
    activeTab,
    focusedCpLineId,
    focusedMetroLineId,
    selectedCpStationId,
    selectedStationId,
    selectedStcpLineId,
    selectedStcpStopId,
    selectedUnirLineId,
    selectedUnirStopId,
  ]);

  const handleSelectCpTrain = useCallback(
    (tripId: string) => {
      captureVehicleReturnContext();
      clearAllSelections();
      setMode("cp");
      setSelectedCpTrainId(tripId);
      setFollowingVehicleId(tripId);
      const tr = activeCpTrains.find((t) => t.tripId === tripId);
      if (tr) {
        setFocusedCpLineId(tr.lineId);
        triggerFlyTo(tr.lng, tr.lat, 14.8, true, 56, (tr.bearing + 20) % 360);
      }
    },
    [captureVehicleReturnContext, clearAllSelections, activeCpTrains, triggerFlyTo]
  );

  // STCP group/line handlers (clean empty state when cleared/toggled off)
  const handleSelectStcpGroup = useCallback(
    (groupId: StcpGroupId, forceActivate = false) => {
      const group = STCP_GROUP_MAP.get(groupId);
      if (!group) return;
      const ids =
        stcpNetwork?.linesByGroup.get(groupId)?.map((l) => l.id) ??
        group.lineIds;
      setSelectedStcpVehicleId(null);
      setSelectedStcpStopId(null);
      setSelectedStcpLineId(null);
      setFollowingVehicleId(null);
      setVisibleStcpLines((prev) => {
        const allSelected =
          ids.length > 0 &&
          prev.size === ids.length &&
          ids.every((id) => prev.has(id));
        if (!forceActivate && allSelected) {
          return new Set();
        }
        return new Set(ids);
      });
    },
    [stcpNetwork]
  );

  const handleFocusStcpLine = useCallback(
    (lineId: string) => {
      clearAllSelections();
      setFocusedMetroLineId(null);
      setSelectedUnirLineId(null);
      setSelectedStcpLineId(lineId);
      setVisibleStcpLines(new Set([lineId]));
      triggerFitBounds(stcpNetwork?.getLineBounds(lineId) ?? null);
    },
    [clearAllSelections, stcpNetwork, triggerFitBounds]
  );

  const handleClearFocusedStcpLine = useCallback(() => {
    setSelectedStcpLineId(null);
    setSelectedStcpVehicleId(null);
    setFollowingVehicleId(null);
    setVisibleStcpLines(new Set());
  }, []);

  const handleFitStcpLine = useCallback(
    (lineId: string) => {
      setFollowingVehicleId(null);
      triggerFitBounds(stcpNetwork?.getLineBounds(lineId) ?? null);
    },
    [stcpNetwork, triggerFitBounds]
  );

  const handleClearStcpLines = useCallback(() => {
    setSelectedStcpLineId(null);
    setSelectedStcpVehicleId(null);
    setSelectedStcpStopId(null);
    setFollowingVehicleId(null);
    setVisibleStcpLines(new Set());
  }, []);

  // UNIR lot/line handlers (clean empty state when cleared/toggled off)
  const handleSelectUnirGroup = useCallback(
    (groupId: UnirGroupId, forceActivate = false) => {
      const ids =
        unirNetwork?.linesByGroup.get(groupId)?.map((l) => l.id) ?? [];
      if (ids.length === 0) return;
      setSelectedUnirVehicleId(null);
      setSelectedUnirStopId(null);
      setSelectedUnirLineId(null);
      setFollowingVehicleId(null);
      setVisibleUnirLines((prev) => {
        const allSelected =
          prev.size === ids.length && ids.every((id) => prev.has(id));
        if (!forceActivate && allSelected) {
          return new Set();
        }
        return new Set(ids);
      });
    },
    [unirNetwork]
  );

  const handleFocusUnirLine = useCallback(
    (lineId: string) => {
      clearAllSelections();
      setFocusedMetroLineId(null);
      setSelectedStcpLineId(null);
      setSelectedUnirLineId(lineId);
      setVisibleUnirLines(new Set([lineId]));
      triggerFitBounds(unirNetwork?.getLineBounds(lineId) ?? null);
    },
    [clearAllSelections, unirNetwork, triggerFitBounds]
  );

  const handleClearFocusedUnirLine = useCallback(() => {
    setSelectedUnirLineId(null);
    setSelectedUnirVehicleId(null);
    setFollowingVehicleId(null);
    setVisibleUnirLines(new Set());
  }, []);

  const handleFitUnirLine = useCallback(
    (lineId: string) => {
      setFollowingVehicleId(null);
      triggerFitBounds(unirNetwork?.getLineBounds(lineId) ?? null);
    },
    [unirNetwork, triggerFitBounds]
  );

  const handleClearUnirLines = useCallback(() => {
    setSelectedUnirLineId(null);
    setSelectedUnirVehicleId(null);
    setSelectedUnirStopId(null);
    setFollowingVehicleId(null);
    setVisibleUnirLines(new Set());
  }, []);

  // Entity selection handlers
  const handleSelectStation = useCallback(
    (stationId: string) => {
      const st = stationMap.get(stationId);
      clearAllSelections();
      setMode("metro");
      setSelectedStationId(stationId);
      if (st) {
        setVisibleLines((prev) => {
          if (st.lines.some((l) => prev.has(l))) return prev;
          const next = new Set(prev);
          st.lines.forEach((l) => next.add(l));
          return next;
        });
        if (typeof window !== "undefined" && window.innerWidth < 768) {
          triggerFlyTo(st.lng, st.lat, undefined, true);
        }
      }
    },
    [clearAllSelections, triggerFlyTo]
  );

  const handlePickStation = useCallback(
    (station: Station) => {
      handleSelectStation(station.id);
      triggerFlyTo(station.lng, station.lat, 14.3, true);
    },
    [handleSelectStation, triggerFlyTo]
  );

  const handleSelectTrain = useCallback(
    (tripId: string) => {
      captureVehicleReturnContext();
      clearAllSelections();
      setSelectedTrainId(tripId);
      setFollowingVehicleId(tripId);
      const tr = activeTrains.find((t) => t.tripId === tripId);
      if (tr) {
        setFocusedMetroLineId(tr.lineId);
        triggerFlyTo(
          tr.lng,
          tr.lat,
          17.1,
          true,
          60,
          (tr.bearing + 25) % 360
        );
      }
    },
    [captureVehicleReturnContext, clearAllSelections, activeTrains, triggerFlyTo]
  );

  const handleSelectStcpVehicle = useCallback(
    (vehicleId: string) => {
      captureVehicleReturnContext();
      clearAllSelections();
      setSelectedStcpVehicleId(vehicleId);
      setFollowingVehicleId(vehicleId);
      const v = activeStcpVehicles.find((b) => b.id === vehicleId);
      if (v) {
        setSelectedStcpLineId(v.lineId);
        triggerFlyTo(v.lng, v.lat, 17.1, true, 60, (v.bearing + 25) % 360);
      }
    },
    [captureVehicleReturnContext, clearAllSelections, activeStcpVehicles, triggerFlyTo]
  );

  const handleSelectUnirVehicle = useCallback(
    (vehicleId: string) => {
      captureVehicleReturnContext();
      clearAllSelections();
      setSelectedUnirVehicleId(vehicleId);
      setFollowingVehicleId(vehicleId);
      const v = activeUnirVehicles.find((b) => b.id === vehicleId);
      if (v) {
        setSelectedUnirLineId(v.lineId);
        triggerFlyTo(v.lng, v.lat, 17.1, true, 60, (v.bearing + 25) % 360);
      }
    },
    [captureVehicleReturnContext, clearAllSelections, activeUnirVehicles, triggerFlyTo]
  );

  const handleSelectStcpStop = useCallback(
    (stopId: string) => {
      clearAllSelections();
      setMode("stcp");
      setSelectedStcpStopId(stopId);
      const stop = stcpNetwork?.stopMap.get(stopId);
      if (stop && typeof window !== "undefined" && window.innerWidth < 768) {
        triggerFlyTo(stop.lng, stop.lat, undefined, true);
      }
    },
    [clearAllSelections, stcpNetwork, triggerFlyTo]
  );

  const handlePickStcpStop = useCallback(
    (stop: BusStopWithLines) => {
      handleSelectStcpStop(stop.id);
      setVisibleStcpLines((prev) => {
        if (stop.lines.some((l) => prev.has(l))) return prev;
        return new Set(stop.lines);
      });
      triggerFlyTo(stop.lng, stop.lat, 14.6, true);
    },
    [handleSelectStcpStop, triggerFlyTo]
  );

  const handlePickStcpStopById = useCallback(
    (stopId: string) => {
      const st = stcpNetwork?.stopMap.get(stopId);
      if (st) handlePickStcpStop(st);
    },
    [stcpNetwork, handlePickStcpStop]
  );

  const handleSelectUnirStop = useCallback(
    (stopId: string) => {
      clearAllSelections();
      setMode("unir");
      setSelectedUnirStopId(stopId);
      const stop = unirNetwork?.stopMap.get(stopId);
      if (stop && typeof window !== "undefined" && window.innerWidth < 768) {
        triggerFlyTo(stop.lng, stop.lat, undefined, true);
      }
    },
    [clearAllSelections, unirNetwork, triggerFlyTo]
  );

  const handlePickUnirStop = useCallback(
    (stop: BusStopWithLines) => {
      handleSelectUnirStop(stop.id);
      setVisibleUnirLines((prev) => {
        if (stop.lines.some((l) => prev.has(l))) return prev;
        return new Set(stop.lines);
      });
      triggerFlyTo(stop.lng, stop.lat, 14.3, true);
    },
    [handleSelectUnirStop, triggerFlyTo]
  );

  const handlePickUnirStopById = useCallback(
    (stopId: string) => {
      const st = unirNetwork?.stopMap.get(stopId);
      if (st) handlePickUnirStop(st);
    },
    [unirNetwork, handlePickUnirStop]
  );

  // Geolocation: sets blue dot on map & finds nearest Metro station / STCP / UNIR stop
  const handleFindNearest = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      showGeoNotice("Geolocalização não disponível neste navegador.");
      return;
    }

    if (mode === "stcp" && !stcpNetwork) ensureStcpLoaded();
    if (mode === "unir" && !unirNetwork) ensureUnirLoaded();

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude, accuracy } = pos.coords;
        setUserLocation({
          lat: latitude,
          lng: longitude,
          accuracyM: accuracy || 25,
        });

        if (mode === "metro") {
          const ranked: NearbyCandidate[] = stations
            .map((s) => ({
              id: s.id,
              name: s.name,
              lines: s.lines,
              distanceM: Math.round(
                haversineMeters(longitude, latitude, s.lng, s.lat)
              ),
              lat: s.lat,
              lng: s.lng,
            }))
            .sort((a, b) => a.distanceM - b.distanceM);

          const closest = ranked[0];
          const nearby = ranked.filter(
            (r) => r.distanceM <= 150 || r.distanceM - closest.distanceM <= 150
          );

          if (nearby.length > 1) {
            setNearbyCandidates(nearby.slice(0, 6));
          } else if (closest) {
            const st = stationMap.get(closest.id);
            if (st) handlePickStation(st);
          }
          return;
        }

        if (mode === "cp") {
          const ranked: NearbyCandidate[] = cpStations
            .map((s) => ({
              id: s.id,
              name: s.name,
              lines: s.lines,
              distanceM: Math.round(
                haversineMeters(longitude, latitude, s.lng, s.lat)
              ),
              lat: s.lat,
              lng: s.lng,
            }))
            .sort((a, b) => a.distanceM - b.distanceM);

          const closest = ranked[0];
          const nearby = ranked.filter(
            (r) => r.distanceM <= 250 || r.distanceM - closest.distanceM <= 200
          );

          if (nearby.length > 1) {
            setNearbyCandidates(nearby.slice(0, 6));
          } else if (closest) {
            const st = cpStationMap.get(closest.id);
            if (st) handlePickCpStation(st);
          }
          return;
        }

        const net = mode === "stcp" ? stcpNetwork : unirNetwork;
        if (!net || net.allStops.length === 0) {
          triggerFlyTo(longitude, latitude, 14.5, false);
          showGeoNotice(
            mode === "unir"
              ? "GTFS da UNIR ainda não foi importado."
              : "A carregar paragens STCP… tenta novamente."
          );
          return;
        }

        const ranked: NearbyCandidate[] = net.allStops
          .map((s) => ({
            id: s.id,
            name: s.name,
            code: s.code,
            lines: s.lines,
            distanceM: Math.round(
              haversineMeters(longitude, latitude, s.lng, s.lat)
            ),
            lat: s.lat,
            lng: s.lng,
          }))
          .sort((a, b) => a.distanceM - b.distanceM);

        const closest = ranked[0];
        const nearby = ranked.filter(
          (r) => r.distanceM <= 150 || r.distanceM - closest.distanceM <= 150
        );

        if (nearby.length > 1) {
          setNearbyCandidates(nearby.slice(0, 8));
        } else if (closest) {
          if (mode === "stcp") handlePickStcpStopById(closest.id);
          else handlePickUnirStopById(closest.id);
        }
      },
      () => {
        setLocating(false);
        showGeoNotice(
          "Não foi possível obter a localização. Verifica as permissões do browser."
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 }
    );
  }, [
    mode,
    stcpNetwork,
    unirNetwork,
    ensureStcpLoaded,
    ensureUnirLoaded,
    handlePickStation,
    handlePickCpStation,
    handlePickStcpStopById,
    handlePickUnirStopById,
    triggerFlyTo,
    showGeoNotice,
  ]);

  const handleSelectNearbyCandidate = useCallback(
    (item: NearbyCandidate) => {
      setNearbyCandidates([]);
      if (mode === "metro") {
        const st = stationMap.get(item.id);
        if (st) handlePickStation(st);
      } else if (mode === "cp") {
        const st = cpStationMap.get(item.id);
        if (st) handlePickCpStation(st);
      } else if (mode === "stcp") {
        handlePickStcpStopById(item.id);
      } else {
        handlePickUnirStopById(item.id);
      }
    },
    [mode, handlePickStation, handlePickCpStation, handlePickStcpStopById, handlePickUnirStopById]
  );

  const handlePickFavorite = useCallback(
    (fav: FavoriteEntry) => {
      if (fav.mode === "metro") {
        const st = stationMap.get(fav.id);
        if (st) handlePickStation(st);
      } else if (fav.mode === "cp") {
        const st = cpStationMap.get(fav.id);
        if (st) handlePickCpStation(st);
      } else if (fav.mode === "stcp") {
        handlePickStcpStopById(fav.id);
      } else {
        handlePickUnirStopById(fav.id);
      }
    },
    [handlePickStation, handlePickCpStation, handlePickStcpStopById, handlePickUnirStopById]
  );

  useEffect(() => {
    if (!pendingRouteParams) return;
    const { from, to } = pendingRouteParams;
    const needsStcp = from.startsWith("stcp:") || to.startsWith("stcp:");
    const needsUnir = from.startsWith("unir:") || to.startsWith("unir:");
    if (needsStcp && !stcpNetwork) return;
    if (needsUnir && !unirNetwork) return;

    const fromStop = resolvePlannerStopByKey(from, stcpNetwork, unirNetwork);
    const toStop = resolvePlannerStopByKey(to, stcpNetwork, unirNetwork);
    const raf = requestAnimationFrame(() => {
      if (fromStop && toStop) {
        setPlannerInitialOrigin(fromStop);
        setPlannerInitialDest(toStop);
        setPlannerOpen(true);
      }
      setPendingRouteParams(null);
    });
    return () => cancelAnimationFrame(raf);
  }, [pendingRouteParams, stcpNetwork, unirNetwork]);

  const handleOpenPlanner = useCallback(() => {
    setPlannerOpen(true);
    ensureStcpLoaded();
    ensureUnirLoaded();
  }, [ensureStcpLoaded, ensureUnirLoaded]);

  const handlePlanRouteToStop = useCallback(
    (stop: PlannerStop) => {
      setPlannerInitialOrigin(null);
      setPlannerInitialDest(stop);
      setPlannerAutoGpsNonce((n) => n + 1);
      setPlannerOpen(true);
      ensureStcpLoaded();
      ensureUnirLoaded();
    },
    [ensureStcpLoaded, ensureUnirLoaded]
  );

  const handleShowJourneyOnMap = useCallback(
    (journey: PlannedJourney) => {
      if (journey.legs.length === 0) return;
      clearAllSelections();
      setFocusedMetroLineId(null);
      setFocusedCpLineId(null);
      setSelectedStcpLineId(null);
      setSelectedUnirLineId(null);
      setPlannerOpen(false);
      setActivePlannedJourney(journey);
      setJourneyStepsOpen(false);

      const metroIds = new Set<LineId>();
      const cpIds = new Set<CpLineId>();
      const stcpIds = new Set<string>();
      const unirIds = new Set<string>();
      for (const leg of journey.legs) {
        if (leg.mode === "metro") metroIds.add(leg.lineId as LineId);
        else if (leg.mode === "cp") cpIds.add(leg.lineId as CpLineId);
        else if (leg.mode === "stcp") stcpIds.add(leg.lineId);
        else unirIds.add(leg.lineId);
      }
      if (metroIds.size > 0) setVisibleLines(metroIds);
      if (cpIds.size > 0) setVisibleCpLines(cpIds);
      if (stcpIds.size > 0) setVisibleStcpLines(stcpIds);
      if (unirIds.size > 0) setVisibleUnirLines(unirIds);

      const firstMode = journey.legs[0].mode;
      setMode(firstMode);
      setActiveTab(firstMode);

      const geo = buildPlannedJourneyGeoJson(journey);
      if (geo.bounds) {
        triggerFitBounds(geo.bounds);
      }
    },
    [clearAllSelections, triggerFitBounds]
  );

  const handleToggleAlightAlert = useCallback((journey: PlannedJourney) => {
    if (journey.legs.length === 0) return;
    const stages = journey.legs.map((leg, idx) => ({
      stopName: leg.toStop.name,
      lat: leg.toStop.lat,
      lng: leg.toStop.lng,
      lineLabel: leg.lineLabel,
      isTransfer: idx < journey.legs.length - 1,
    }));
    setAlightAlert((cur) => {
      const curStage = cur?.stages[cur.stageIndex];
      if (curStage && stages.some((s) => s.stopName === curStage.stopName)) {
        return null;
      }
      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "default"
      ) {
        Notification.requestPermission().catch(() => {});
      }
      return {
        stages,
        stageIndex: 0,
        distanceM: null,
        triggered: false,
      };
    });
    setPlannerOpen(false);
  }, []);

  const currentAlertStage = alightAlert
    ? alightAlert.stages[alightAlert.stageIndex] ?? null
    : null;
  const alertTargetName = currentAlertStage?.stopName ?? null;
  const alertTargetLat = currentAlertStage?.lat ?? null;
  const alertTargetLng = currentAlertStage?.lng ?? null;

  useEffect(() => {
    if (
      !alertTargetName ||
      alertTargetLat === null ||
      alertTargetLng === null ||
      typeof navigator === "undefined" ||
      !navigator.geolocation
    ) {
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const distM = Math.round(
          haversineMeters(
            pos.coords.longitude,
            pos.coords.latitude,
            alertTargetLng,
            alertTargetLat
          )
        );
        setAlightAlert((cur) => {
          if (!cur) return cur;
          const stage = cur.stages[cur.stageIndex];
          if (!stage || stage.stopName !== alertTargetName) return cur;

          // Auto-advance from transfer stage once the user has left it behind
          if (
            cur.triggered &&
            cur.stageIndex < cur.stages.length - 1 &&
            distM > 450
          ) {
            return {
              ...cur,
              stageIndex: cur.stageIndex + 1,
              distanceM: null,
              triggered: false,
            };
          }

          const shouldTrigger = !cur.triggered && distM <= 350;
          if (shouldTrigger) {
            try {
              if (
                typeof window !== "undefined" &&
                "Notification" in window &&
                Notification.permission === "granted"
              ) {
                new Notification(
                  stage.isTransfer
                    ? "Transportes do Porto — Troca próxima!"
                    : "Transportes do Porto — Quase a chegar!",
                  {
                    body: stage.isTransfer
                      ? `Saia em ${stage.stopName} para trocar de linha (${distM} m).`
                      : `Prepare-se para sair em ${stage.stopName} (${distM} m).`,
                  }
                );
              }
            } catch {
              // Ignore notification errors
            }
            try {
              navigator.vibrate?.([200, 100, 200]);
            } catch {
              // Ignore vibrate errors
            }
          }
          return {
            ...cur,
            distanceM: distM,
            triggered: cur.triggered || shouldTrigger,
          };
        });
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [alertTargetName, alertTargetLat, alertTargetLng]);

  const handleCenterPorto = useCallback(() => {
    triggerFlyTo(PORTO_CENTER.lng, PORTO_CENTER.lat, PORTO_CENTER.zoom, false);
  }, [triggerFlyTo]);

  const handleCenterOn = useCallback(
    (lng: number, lat: number, zoom = 14.3) => {
      triggerFlyTo(lng, lat, zoom, true);
    },
    [triggerFlyTo]
  );

  const handleToggle3D = useCallback(() => {
    setIs3D((prev) => !prev);
  }, []);

  const lineCounts = useMemo(() => {
    const counts: Record<LineId, number> = {
      A: 0,
      B: 0,
      C: 0,
      D: 0,
      E: 0,
      F: 0,
    };
    for (const tr of activeTrains) counts[tr.lineId] += 1;
    return counts;
  }, [activeTrains]);

  const stcpLineCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const v of activeStcpVehicles) {
      counts[v.lineId] = (counts[v.lineId] ?? 0) + 1;
    }
    return counts;
  }, [activeStcpVehicles]);

  const unirLineCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const v of activeUnirVehicles) {
      counts[v.lineId] = (counts[v.lineId] ?? 0) + 1;
    }
    return counts;
  }, [activeUnirVehicles]);

  const selectedStation = useMemo(
    () => (selectedStationId ? stationMap.get(selectedStationId) ?? null : null),
    [selectedStationId]
  );
  const selectedTrain = useMemo(
    () =>
      selectedTrainId
        ? activeTrains.find((t) => t.tripId === selectedTrainId) ?? null
        : null,
    [selectedTrainId, activeTrains]
  );
  const cpLineCounts = useMemo(() => {
    const counts: Record<CpLineId, number> = {
      AV: 0,
      BR: 0,
      GU: 0,
      MA: 0,
    };
    const pool =
      visibleCpLines.size === ALL_CP_LINE_IDS.length
        ? activeCpTrains
        : simClockSec !== null
          ? computeActiveCpTrains(simClockSec)
          : activeCpTrains;
    for (const tr of pool) counts[tr.lineId] += 1;
    return counts;
  }, [visibleCpLines, activeCpTrains, simClockSec]);

  const totalCpActiveCount = useMemo(
    () =>
      cpLineCounts.AV + cpLineCounts.BR + cpLineCounts.GU + cpLineCounts.MA,
    [cpLineCounts]
  );

  const selectedCpStation = useMemo(
    () =>
      selectedCpStationId ? cpStationMap.get(selectedCpStationId) ?? null : null,
    [selectedCpStationId]
  );
  const selectedCpTrain = useMemo(
    () =>
      selectedCpTrainId
        ? activeCpTrains.find((t) => t.tripId === selectedCpTrainId) ?? null
        : null,
    [selectedCpTrainId, activeCpTrains]
  );
  const focusedCpLine = useMemo(
    () => (focusedCpLineId ? cpLineMap.get(focusedCpLineId) ?? null : null),
    [focusedCpLineId]
  );

  const cpDepartures = useMemo(() => {
    if (!selectedCpStationId || simClockSec === null) return [];
    return getCpUpcomingDepartures(selectedCpStationId, simClockSec, undefined, 20);
  }, [selectedCpStationId, simClockSec]);

  const selectedCpLiveStatus = useMemo(() => {
    if (!selectedCpTrain || cpLiveItems.length === 0 || simClockSec === null) {
      return null;
    }
    return matchCpDepartureStatus(
      {
        headsign: selectedCpTrain.headsign,
        scheduledSec: simClockSec,
      },
      cpLiveItems
    );
  }, [selectedCpTrain, cpLiveItems, simClockSec]);

  // Fetch CP live station delays/cancellations via IP proxy (30s refresh while a CP station or train is open)
  const activeCpTargetStationId =
    selectedCpStationId ?? selectedCpTrain?.fromStationId ?? null;

  useEffect(() => {
    if (!activeCpTargetStationId) {
      const raf = requestAnimationFrame(() => setCpLiveItems([]));
      return () => cancelAnimationFrame(raf);
    }
    let cancelled = false;
    const loadCpLive = async () => {
      try {
        const res = await fetch(
          `/api/cp/station/${encodeURIComponent(activeCpTargetStationId)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as CpStationLiveResponse;
        if (!cancelled && Array.isArray(data.items)) {
          setCpLiveItems(data.items);
        }
      } catch {
        // Silent fallback to official GTFS schedule
      }
    };
    loadCpLive();
    const interval = setInterval(loadCpLive, 30_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeCpTargetStationId]);
  const selectedStcpVehicle = useMemo(
    () =>
      selectedStcpVehicleId
        ? activeStcpVehicles.find((b) => b.id === selectedStcpVehicleId) ?? null
        : null,
    [selectedStcpVehicleId, activeStcpVehicles]
  );
  const selectedUnirVehicle = useMemo(
    () =>
      selectedUnirVehicleId
        ? activeUnirVehicles.find((b) => b.id === selectedUnirVehicleId) ?? null
        : null,
    [selectedUnirVehicleId, activeUnirVehicles]
  );
  const selectedStcpStop = useMemo(
    () =>
      selectedStcpStopId && stcpNetwork
        ? stcpNetwork.stopMap.get(selectedStcpStopId) ?? null
        : null,
    [selectedStcpStopId, stcpNetwork]
  );
  const selectedUnirStop = useMemo(
    () =>
      selectedUnirStopId && unirNetwork
        ? unirNetwork.stopMap.get(selectedUnirStopId) ?? null
        : null,
    [selectedUnirStopId, unirNetwork]
  );
  const focusedMetroLine = useMemo(
    () =>
      focusedMetroLineId ? lineMap.get(focusedMetroLineId) ?? null : null,
    [focusedMetroLineId]
  );
  const selectedStcpLine = useMemo(
    () =>
      selectedStcpLineId && stcpNetwork
        ? stcpNetwork.lineMap.get(selectedStcpLineId) ?? null
        : null,
    [selectedStcpLineId, stcpNetwork]
  );
  const selectedUnirLine = useMemo(
    () =>
      selectedUnirLineId && unirNetwork
        ? unirNetwork.lineMap.get(selectedUnirLineId) ?? null
        : null,
    [selectedUnirLineId, unirNetwork]
  );

  const handleToggleFollow = useCallback(() => {
    const activeId =
      selectedTrainId ??
      selectedCpTrainId ??
      selectedStcpVehicleId ??
      selectedUnirVehicleId;
    if (!activeId) return;
    if (followingVehicleId === activeId) {
      setFollowingVehicleId(null);
      return;
    }
    setFollowingVehicleId(activeId);
    const target =
      selectedTrain ??
      selectedCpTrain ??
      selectedStcpVehicle ??
      selectedUnirVehicle;
    if (target) {
      triggerFlyTo(
        target.lng,
        target.lat,
        selectedCpTrain ? 14.8 : 17.1,
        true,
        selectedCpTrain ? 56 : 60,
        (target.bearing + 25) % 360
      );
    }
  }, [
    selectedTrainId,
    selectedCpTrainId,
    selectedStcpVehicleId,
    selectedUnirVehicleId,
    followingVehicleId,
    selectedTrain,
    selectedCpTrain,
    selectedStcpVehicle,
    selectedUnirVehicle,
    triggerFlyTo,
  ]);

  const handleShowFullLine = useCallback(() => {
    vehicleReturnContextRef.current = null;
    setFollowingVehicleId(null);
    if (selectedTrain) {
      const lid = selectedTrain.lineId;
      setSelectedTrainId(null);
      setFocusedMetroLineId(lid);
      setVisibleLines(new Set([lid]));
      triggerFitBounds(getLineBounds(lid));
    } else if (selectedCpTrain) {
      const lid = selectedCpTrain.lineId;
      setSelectedCpTrainId(null);
      setFocusedCpLineId(lid);
      setVisibleCpLines(new Set([lid]));
      triggerFitBounds(getCpLineBounds(lid));
    } else if (selectedStcpVehicle) {
      const lid = selectedStcpVehicle.lineId;
      setSelectedStcpVehicleId(null);
      setSelectedStcpLineId(lid);
      setVisibleStcpLines(new Set([lid]));
      triggerFitBounds(stcpNetwork?.getLineBounds(lid) ?? null);
    } else if (selectedUnirVehicle) {
      const lid = selectedUnirVehicle.lineId;
      setSelectedUnirVehicleId(null);
      setSelectedUnirLineId(lid);
      setVisibleUnirLines(new Set([lid]));
      triggerFitBounds(unirNetwork?.getLineBounds(lid) ?? null);
    } else if (focusedMetroLineId) {
      triggerFitBounds(getLineBounds(focusedMetroLineId));
    } else if (focusedCpLineId) {
      triggerFitBounds(getCpLineBounds(focusedCpLineId));
    } else if (selectedStcpLineId) {
      triggerFitBounds(stcpNetwork?.getLineBounds(selectedStcpLineId) ?? null);
    } else if (selectedUnirLineId) {
      triggerFitBounds(unirNetwork?.getLineBounds(selectedUnirLineId) ?? null);
    }
  }, [
    selectedTrain,
    selectedCpTrain,
    selectedStcpVehicle,
    selectedUnirVehicle,
    focusedMetroLineId,
    focusedCpLineId,
    selectedStcpLineId,
    selectedUnirLineId,
    stcpNetwork,
    unirNetwork,
    triggerFitBounds,
  ]);

  const handleBackFromVehicle = useCallback(() => {
    setFollowingVehicleId(null);
    setSelectedTrainId(null);
    setSelectedCpTrainId(null);
    setSelectedStcpVehicleId(null);
    setSelectedUnirVehicleId(null);

    const ctx = vehicleReturnContextRef.current;
    vehicleReturnContextRef.current = null;

    if (!ctx) return;

    if (ctx.kind === "stop") {
      setFocusedMetroLineId(null);
      setFocusedCpLineId(null);
      setSelectedStcpLineId(null);
      setSelectedUnirLineId(null);
      if (ctx.mode === "metro") setSelectedStationId(ctx.id);
      else if (ctx.mode === "cp") setSelectedCpStationId(ctx.id);
      else if (ctx.mode === "stcp") setSelectedStcpStopId(ctx.id);
      else setSelectedUnirStopId(ctx.id);
    } else if (ctx.kind === "favorites") {
      setFocusedMetroLineId(null);
      setFocusedCpLineId(null);
      setSelectedStcpLineId(null);
      setSelectedUnirLineId(null);
      setFavListOpenNonce((n) => n + 1);
    } else if (ctx.kind === "list") {
      setFocusedMetroLineId(null);
      setFocusedCpLineId(null);
      setSelectedStcpLineId(null);
      setSelectedUnirLineId(null);
    }
  }, []);

  const stcpVehiclesAtStop = useMemo(() => {
    if (!selectedStcpStop || !stcpNetwork || simClockSec === null) return [];
    const stopLinesSet = new Set(selectedStcpStop.lines);
    let vehicles: BusVehicle[] = [];
    if (stcpApiSource === "live_gps" && liveStcpVehicles.length > 0) {
      vehicles = stcpNetwork.mapLiveVehicles(liveStcpVehicles, stopLinesSet, 0);
    }
    const coveredLines = new Set(
      stcpNetwork.computeStopArrivals(selectedStcpStop, vehicles).map((a) => a.vehicle.lineId)
    );
    const missingLines = new Set(
      selectedStcpStop.lines.filter((lid) => !coveredLines.has(lid))
    );
    if (missingLines.size > 0) {
      vehicles = [
        ...vehicles,
        ...stcpNetwork.computeSimulatedVehicles(simClockSec, missingLines),
      ];
    }
    return vehicles;
  }, [selectedStcpStop, stcpNetwork, simClockSec, stcpApiSource, liveStcpVehicles]);

  const unirVehiclesAtStop = useMemo(() => {
    if (!selectedUnirStop || !unirNetwork || simClockSec === null) return [];
    const stopLinesSet = new Set(selectedUnirStop.lines);
    let vehicles: BusVehicle[] = [];
    if (unirApiSource === "live_gps" && liveUnirVehicles.length > 0) {
      vehicles = unirNetwork.mapLiveVehicles(liveUnirVehicles, stopLinesSet, 0);
    }
    const coveredLines = new Set(
      unirNetwork.computeStopArrivals(selectedUnirStop, vehicles).map((a) => a.vehicle.lineId)
    );
    const missingLines = new Set(
      selectedUnirStop.lines.filter((lid) => !coveredLines.has(lid))
    );
    if (missingLines.size > 0) {
      vehicles = [
        ...vehicles,
        ...unirNetwork.computeSimulatedVehicles(simClockSec, missingLines),
      ];
    }
    return vehicles;
  }, [selectedUnirStop, unirNetwork, simClockSec, unirApiSource, liveUnirVehicles]);

  const stcpVehiclesOnLine = useMemo(() => {
    if (!selectedStcpLine) return [];
    return activeStcpVehicles.filter((v) => v.lineId === selectedStcpLine.id);
  }, [selectedStcpLine, activeStcpVehicles]);

  const unirVehiclesOnLine = useMemo(() => {
    if (!selectedUnirLine) return [];
    return activeUnirVehicles.filter((v) => v.lineId === selectedUnirLine.id);
  }, [selectedUnirLine, activeUnirVehicles]);

  // Always show ALL Metro lines arriving at the clicked station (up to 59 min)
  const upcomingDepartures = useMemo(() => {
    if (!selectedStationId || simClockSec === null) return [];
    return getUpcomingDepartures(selectedStationId, simClockSec, undefined, 20);
  }, [selectedStationId, simClockSec]);

  // Total active Metro trains across the entire network for unified header subtitle
  const totalMetroActiveCount = useMemo(() => {
    if (visibleLines.size === ALL_LINE_IDS.length) return activeTrains.length;
    if (simClockSec === null) return activeTrains.length;
    return computeActiveTrains(simClockSec).length;
  }, [visibleLines, activeTrains.length, simClockSec]);

  // Compute multi-network visibility & filters for Favorites tab vs normal operator mode
  const isFavTab = activeTab === "favorites";

  const networkVisibility = useMemo<NetworkVisibility>(() => {
    const journeyModes = new Set<TransitMode>(
      activePlannedJourney?.legs.map((l) => l.mode) ?? []
    );
    if (!isFavTab) {
      return {
        metro: mode === "metro" || journeyModes.has("metro"),
        cp: mode === "cp" || journeyModes.has("cp"),
        stcp: mode === "stcp" || journeyModes.has("stcp"),
        unir: mode === "unir" || journeyModes.has("unir"),
      };
    }
    if (favSelectedLine) {
      return {
        metro: favSelectedLine.mode === "metro",
        cp: favSelectedLine.mode === "cp",
        stcp: favSelectedLine.mode === "stcp",
        unir: favSelectedLine.mode === "unir",
      };
    }
    return {
      metro: favNetworkFilter.has("metro"),
      cp: favNetworkFilter.has("cp"),
      stcp: favNetworkFilter.has("stcp"),
      unir: favNetworkFilter.has("unir"),
    };
  }, [isFavTab, mode, favNetworkFilter, favSelectedLine, activePlannedJourney]);

  const favMapSets = useMemo(() => {
    const metroLines = new Set<LineId>();
    const cpLinesSet = new Set<CpLineId>();
    const stcpLines = new Set<string>();
    const unirLines = new Set<string>();
    const metroStops = new Set<string>();
    const cpStops = new Set<string>();
    const stcpStops = new Set<string>();
    const unirStops = new Set<string>();

    if (!isFavTab) {
      return {
        metroLines,
        cpLinesSet,
        stcpLines,
        unirLines,
        metroStops,
        cpStops,
        stcpStops,
        unirStops,
      };
    }

    if (favSelectedLine) {
      if (favSelectedLine.mode === "metro") {
        metroLines.add(favSelectedLine.lineId as LineId);
      } else if (favSelectedLine.mode === "cp") {
        cpLinesSet.add(favSelectedLine.lineId as CpLineId);
      } else if (favSelectedLine.mode === "stcp") {
        stcpLines.add(favSelectedLine.lineId);
      } else {
        unirLines.add(favSelectedLine.lineId);
      }
    } else {
      for (const f of favorites) {
        if (!favNetworkFilter.has(f.mode)) continue;
        const kind = f.kind ?? "stop";
        if (kind === "line") {
          if (f.mode === "metro") metroLines.add(f.id as LineId);
          else if (f.mode === "cp") cpLinesSet.add(f.id as CpLineId);
          else if (f.mode === "stcp") stcpLines.add(f.id);
          else unirLines.add(f.id);
        } else {
          if (f.mode === "metro") metroStops.add(f.id);
          else if (f.mode === "cp") cpStops.add(f.id);
          else if (f.mode === "stcp") stcpStops.add(f.id);
          else unirStops.add(f.id);
        }
      }
    }

    return {
      metroLines,
      cpLinesSet,
      stcpLines,
      unirLines,
      metroStops,
      cpStops,
      stcpStops,
      unirStops,
    };
  }, [isFavTab, favSelectedLine, favorites, favNetworkFilter]);

  const mapVisibleMetroLines = isFavTab ? favMapSets.metroLines : visibleLines;
  const mapVisibleCpLines = isFavTab ? favMapSets.cpLinesSet : visibleCpLines;
  const mapVisibleStcpLines = isFavTab ? favMapSets.stcpLines : visibleStcpLines;
  const mapVisibleUnirLines = isFavTab ? favMapSets.unirLines : visibleUnirLines;
  const extraMetroStationIds = isFavTab ? favMapSets.metroStops : undefined;
  const extraCpStationIds = isFavTab ? favMapSets.cpStops : undefined;
  const extraStcpStopIds = isFavTab ? favMapSets.stcpStops : undefined;
  const extraUnirStopIds = isFavTab ? favMapSets.unirStops : undefined;

  const handleMapReady = useCallback(() => {
    setMapReady(true);
  }, []);

  const isSheetOpen = Boolean(
    selectedStation ||
      selectedTrain ||
      focusedMetroLine ||
      selectedCpStation ||
      selectedCpTrain ||
      focusedCpLine ||
      selectedStcpVehicle ||
      selectedStcpStop ||
      selectedStcpLine ||
      selectedUnirVehicle ||
      selectedUnirStop ||
      selectedUnirLine
  );

  // Sync active mode / selection to URL query params
  useEffect(() => {
    if (!urlHydratedRef.current || typeof window === "undefined") return;
    if (pendingUrlRef.current) return;
    const params = new URLSearchParams();
    if (mode === "metro") {
      if (selectedStationId) {
        params.set("mode", "metro");
        params.set("station", selectedStationId);
      } else if (selectedTrain) {
        params.set("mode", "metro");
        params.set("line", selectedTrain.lineId);
      } else if (focusedMetroLineId) {
        params.set("mode", "metro");
        params.set("line", focusedMetroLineId);
      } else if (visibleLines.size === 1) {
        params.set("mode", "metro");
        params.set("line", [...visibleLines][0]);
      }
    } else if (mode === "cp") {
      params.set("mode", "cp");
      if (selectedCpStationId) {
        params.set("station", selectedCpStationId);
      } else if (selectedCpTrain) {
        params.set("line", selectedCpTrain.lineId);
      } else if (focusedCpLineId) {
        params.set("line", focusedCpLineId);
      } else if (visibleCpLines.size === 1) {
        params.set("line", [...visibleCpLines][0]);
      }
    } else if (mode === "stcp") {
      params.set("mode", "stcp");
      if (selectedStcpStop) {
        params.set("stop", selectedStcpStop.code);
      } else if (selectedStcpLine) {
        params.set("line", selectedStcpLine.id);
      } else if (selectedStcpVehicle) {
        params.set("line", selectedStcpVehicle.lineId);
      } else if (visibleStcpLines.size === 1) {
        params.set("line", [...visibleStcpLines][0]);
      }
    } else {
      params.set("mode", "unir");
      if (selectedUnirStop) {
        params.set("stop", selectedUnirStop.code);
      } else if (selectedUnirLine) {
        params.set("line", selectedUnirLine.id);
      } else if (selectedUnirVehicle) {
        params.set("line", selectedUnirVehicle.lineId);
      } else if (visibleUnirLines.size === 1) {
        params.set("line", [...visibleUnirLines][0]);
      }
    }
    const qs = params.toString();
    const nextUrl = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [
    mode,
    selectedStationId,
    selectedTrain,
    focusedMetroLineId,
    visibleLines,
    selectedStcpStop,
    selectedStcpLine,
    selectedStcpVehicle,
    visibleStcpLines,
    selectedUnirStop,
    selectedUnirLine,
    selectedUnirVehicle,
    visibleUnirLines,
  ]);

  const followedVehicleInfo = useMemo(() => {
    if (!followingVehicleId) return null;
    if (selectedTrain && selectedTrain.tripId === followingVehicleId) {
      const line = lineMap.get(selectedTrain.lineId);
      return {
        badge: selectedTrain.lineId,
        color: line?.color ?? "#0072CE",
        textColor: line?.textColor ?? "#FFFFFF",
        headsign: selectedTrain.headsign,
        pct: Math.round(
          Math.max(0, Math.min(1, selectedTrain.segmentProgress)) * 100
        ),
        statusText:
          selectedTrain.status === "stopped"
            ? `Parado: ${selectedTrain.fromStationName}`
            : `Próx.: ${selectedTrain.toStationName}`,
        isPill: false,
      };
    }
    if (selectedCpTrain && selectedCpTrain.tripId === followingVehicleId) {
      const line = cpLineMap.get(selectedCpTrain.lineId);
      return {
        badge: selectedCpTrain.lineId,
        color: line?.color ?? "#006A4E",
        textColor: line?.textColor ?? "#FFFFFF",
        headsign: selectedCpTrain.headsign,
        pct: Math.round(
          Math.max(0, Math.min(1, selectedCpTrain.segmentProgress)) * 100
        ),
        statusText:
          selectedCpTrain.status === "stopped"
            ? `Parado: ${selectedCpTrain.fromStationName}`
            : `Próx.: ${selectedCpTrain.toStationName}`,
        isPill: true,
      };
    }
    const bus =
      selectedStcpVehicle?.id === followingVehicleId
        ? selectedStcpVehicle
        : selectedUnirVehicle?.id === followingVehicleId
          ? selectedUnirVehicle
          : null;
    if (bus) {
      const net = bus.operator === "unir" ? unirNetwork : stcpNetwork;
      const line = net?.lineMap.get(bus.lineId);
      return {
        badge: bus.lineId,
        color:
          line?.color ?? (bus.operator === "unir" ? "#009B77" : "#0072CE"),
        textColor: line?.textColor ?? "#FFFFFF",
        headsign: bus.headsign,
        pct: Math.round(Math.max(0, Math.min(1, bus.segmentProgress)) * 100),
        statusText:
          bus.status === "stopped"
            ? `Parado: ${bus.fromStopName}`
            : `Próx.: ${bus.toStopName}`,
        isPill: true,
      };
    }
    return null;
  }, [
    followingVehicleId,
    selectedTrain,
    selectedStcpVehicle,
    selectedUnirVehicle,
    stcpNetwork,
    unirNetwork,
  ]);

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#eef2f6] text-slate-900 select-none dark:bg-slate-950 dark:text-slate-100">
      <ServiceAlertBanner mode={mode} />

      <MetroMap
        mode={mode}
        networkVisibility={networkVisibility}
        theme={theme}
        visibleLines={mapVisibleMetroLines}
        extraMetroStationIds={extraMetroStationIds}
        visibleCpLines={mapVisibleCpLines}
        extraCpStationIds={extraCpStationIds}
        visibleStcpLines={mapVisibleStcpLines}
        extraStcpStopIds={extraStcpStopIds}
        visibleUnirLines={mapVisibleUnirLines}
        extraUnirStopIds={extraUnirStopIds}
        stcpNetwork={stcpNetwork}
        unirNetwork={unirNetwork}
        liveStcpVehicles={liveStcpVehicles}
        stcpFetchedAtMs={stcpFetchedAtMs}
        stcpSource={stcpApiSource}
        liveUnirVehicles={liveUnirVehicles}
        unirFetchedAtMs={unirFetchedAtMs}
        unirSource={unirApiSource}
        selectedStationId={selectedStationId}
        selectedTrainId={selectedTrainId}
        selectedCpStationId={selectedCpStationId}
        selectedCpTrainId={selectedCpTrainId}
        selectedStcpVehicleId={selectedStcpVehicleId}
        selectedStcpStopId={selectedStcpStopId}
        selectedUnirVehicleId={selectedUnirVehicleId}
        selectedUnirStopId={selectedUnirStopId}
        followingVehicleId={followingVehicleId}
        userLocation={userLocation}
        plannedJourney={activePlannedJourney}
        is3D={is3D}
        flyToRequest={flyToRequest}
        fitBoundsRequest={fitBoundsRequest}
        onMapReady={handleMapReady}
        onSelectStation={handleSelectStation}
        onSelectTrain={handleSelectTrain}
        onSelectCpStation={handleSelectCpStation}
        onSelectCpTrain={handleSelectCpTrain}
        onSelectStcpVehicle={handleSelectStcpVehicle}
        onSelectStcpStop={handleSelectStcpStop}
        onSelectUnirVehicle={handleSelectUnirVehicle}
        onSelectUnirStop={handleSelectUnirStop}
        onStopFollowing={handleStopFollowing}
        onClearSelection={clearAllSelections}
        onTick={handleTick}
        onCpTick={handleCpTick}
        onStcpTick={handleStcpTick}
        onUnirTick={handleUnirTick}
      />

      <Sidebar
        mode={mode}
        activeTab={activeTab}
        favListOpenNonce={favListOpenNonce}
        onChangeTab={handleChangeTab}
        searchInputRef={searchInputRef}
        onSearchFocus={handleSearchFocus}
        favorites={favorites}
        favoriteLineIds={favoriteLineIds}
        favNetworkFilter={favNetworkFilter}
        favSelectedLine={favSelectedLine}
        onToggleFavNetwork={handleToggleFavNetwork}
        onResetFavFilters={handleResetFavFilters}
        onSelectFavLine={handleSelectFavLine}
        onToggleLineFavorite={handleToggleLineFavorite}
        onRemoveFavorite={handleRemoveFavorite}
        onPickFavorite={handlePickFavorite}
        onChangeMode={handleChangeMode}
        activeTrainCount={activeTrains.length}
        totalMetroActiveCount={totalMetroActiveCount}
        activeTrains={activeTrains}
        lineCounts={lineCounts}
        visibleLines={visibleLines}
        focusedMetroLineId={focusedMetroLineId}
        onFocusMetroLine={handleFocusMetroLine}
        onClearFocusedMetroLine={handleClearFocusedMetroLine}
        onFitMetroLine={handleFitMetroLine}
        onResetLines={handleResetLines}
        onPickStation={handlePickStation}
        onSelectMetroStationById={(id) => {
          const st = stationMap.get(id);
          if (st) handlePickStation(st);
        }}
        onSelectMetroTrain={handleSelectTrain}
        totalCpActiveCount={totalCpActiveCount}
        activeCpTrains={activeCpTrains}
        cpLineCounts={cpLineCounts}
        visibleCpLines={visibleCpLines}
        focusedCpLineId={focusedCpLineId}
        onFocusCpLine={handleFocusCpLine}
        onClearFocusedCpLine={handleClearFocusedCpLine}
        onFitCpLine={handleFitCpLine}
        onResetCpLines={handleResetCpLines}
        onPickCpStation={handlePickCpStation}
        onSelectCpStationById={(id) => {
          const st = cpStationMap.get(id);
          if (st) handlePickCpStation(st);
        }}
        onSelectCpTrain={handleSelectCpTrain}
        selectedCpTrain={selectedCpTrain}
        cpLiveStatus={selectedCpLiveStatus}
        metroLineAlerts={metroLineAlerts}
        stcpNetwork={stcpNetwork}
        stcpLoading={stcpLoading}
        activeStcpCount={activeStcpVehicles.length}
        stcpLiveTotal={liveStcpVehicles.length}
        stcpLastLiveMs={stcpLastLiveMs}
        activeStcpVehicles={activeStcpVehicles}
        stcpLineCounts={stcpLineCounts}
        visibleStcpLines={visibleStcpLines}
        selectedStcpLineId={selectedStcpLineId}
        onClearFocusedStcpLine={handleClearFocusedStcpLine}
        onFitStcpLine={handleFitStcpLine}
        onSelectStcpGroup={handleSelectStcpGroup}
        onFocusStcpLine={handleFocusStcpLine}
        onClearStcpLines={handleClearStcpLines}
        onPickStcpStop={handlePickStcpStop}
        onPickStcpStopById={handlePickStcpStopById}
        onSelectStcpVehicle={handleSelectStcpVehicle}
        unirNetwork={unirNetwork}
        unirLoading={unirLoading}
        activeUnirCount={activeUnirVehicles.length}
        activeUnirVehicles={activeUnirVehicles}
        unirLineCounts={unirLineCounts}
        unirLiveCountsByLine={unirLiveCountsByLine}
        unirLiveTotal={liveUnirVehicles.length}
        unirLastLiveMs={unirLastLiveMs}
        visibleUnirLines={visibleUnirLines}
        selectedUnirLineId={selectedUnirLineId}
        onClearFocusedUnirLine={handleClearFocusedUnirLine}
        onFitUnirLine={handleFitUnirLine}
        onSelectUnirGroup={handleSelectUnirGroup}
        onFocusUnirLine={handleFocusUnirLine}
        onClearUnirLines={handleClearUnirLines}
        onPickUnirStop={handlePickUnirStop}
        onPickUnirStopById={handlePickUnirStopById}
        onSelectUnirVehicle={handleSelectUnirVehicle}
        selectedTrain={selectedTrain}
        selectedStcpVehicle={selectedStcpVehicle}
        selectedUnirVehicle={selectedUnirVehicle}
        isFollowing={Boolean(
          followingVehicleId &&
            (followingVehicleId === selectedTrainId ||
              followingVehicleId === selectedCpTrainId ||
              followingVehicleId === selectedStcpVehicleId ||
              followingVehicleId === selectedUnirVehicleId)
        )}
        onToggleFollow={handleToggleFollow}
        onShowFullLine={handleShowFullLine}
        onBackFromVehicle={handleBackFromVehicle}
      />

      {/* Desktop compact floating Follow Card (top-right) */}
      {followedVehicleInfo &&
        !selectedStation &&
        !selectedStcpStop &&
        !selectedUnirStop && (
          <div className="fixed top-4 right-4 z-30 hidden w-72 flex-col gap-2 rounded-2xl border border-black/8 bg-white/92 p-3 shadow-xl shadow-slate-900/10 backdrop-blur-xl md:flex dark:border-white/10 dark:bg-slate-900/92 dark:shadow-black/45">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`flex shrink-0 items-center justify-center rounded-full font-extrabold shadow-xs ${
                    followedVehicleInfo.isPill
                      ? "h-6 px-2 text-[11px]"
                      : "h-6 w-6 text-xs"
                  }`}
                  style={{
                    backgroundColor: followedVehicleInfo.color,
                    color: followedVehicleInfo.textColor,
                  }}
                >
                  {followedVehicleInfo.badge}
                </span>
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                    para {followedVehicleInfo.headsign}
                  </div>
                  <div className="truncate text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                    {followedVehicleInfo.statusText}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleStopFollowing}
                className="shrink-0 rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                Parar
              </button>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className="h-full rounded-full transition-all duration-300 ease-linear"
                style={{
                  width: `${followedVehicleInfo.pct}%`,
                  backgroundColor: followedVehicleInfo.color,
                }}
              />
            </div>
          </div>
        )}

      <DetailPanel
        station={selectedStation}
        departures={upcomingDepartures}
        train={selectedTrain}
        activeTrains={activeTrains}
        focusedMetroLine={focusedMetroLine}
        metroLineAlerts={metroLineAlerts}
        cpStation={selectedCpStation}
        cpDepartures={cpDepartures}
        cpTrain={selectedCpTrain}
        cpLiveItems={cpLiveItems}
        cpLiveStatus={selectedCpLiveStatus}
        activeCpTrains={activeCpTrains}
        focusedCpLine={focusedCpLine}
        simClockSec={simClockSec}
        stcpNetwork={stcpNetwork}
        unirNetwork={unirNetwork}
        stcpVehicle={selectedStcpVehicle}
        activeStcpVehicles={activeStcpVehicles}
        stcpStop={selectedStcpStop}
        stcpVehiclesAtStop={stcpVehiclesAtStop}
        stcpLine={selectedStcpLine}
        stcpVehiclesOnLine={stcpVehiclesOnLine}
        unirVehicle={selectedUnirVehicle}
        activeUnirVehicles={activeUnirVehicles}
        unirStop={selectedUnirStop}
        unirVehiclesAtStop={unirVehiclesAtStop}
        unirLine={selectedUnirLine}
        unirVehiclesOnLine={unirVehiclesOnLine}
        isFollowing={Boolean(
          followingVehicleId &&
            (followingVehicleId === selectedTrainId ||
              followingVehicleId === selectedCpTrainId ||
              followingVehicleId === selectedStcpVehicleId ||
              followingVehicleId === selectedUnirVehicleId)
        )}
        onToggleFollow={handleToggleFollow}
        onShowFullLine={handleShowFullLine}
        onBackFromVehicle={handleBackFromVehicle}
        onClearFocusedLine={
          mode === "metro"
            ? handleClearFocusedMetroLine
            : mode === "cp"
              ? handleClearFocusedCpLine
              : mode === "stcp"
                ? handleClearFocusedStcpLine
                : handleClearFocusedUnirLine
        }
        onFitFocusedLine={() => {
          if (mode === "metro" && focusedMetroLineId) {
            handleFitMetroLine(focusedMetroLineId);
          } else if (mode === "cp" && focusedCpLineId) {
            handleFitCpLine(focusedCpLineId);
          } else if (mode === "stcp" && selectedStcpLineId) {
            handleFitStcpLine(selectedStcpLineId);
          } else if (mode === "unir" && selectedUnirLineId) {
            handleFitUnirLine(selectedUnirLineId);
          }
        }}
        onFocusMetroLine={handleFocusMetroLine}
        onFocusCpLine={handleFocusCpLine}
        onFocusStcpLine={handleFocusStcpLine}
        onFocusUnirLine={handleFocusUnirLine}
        stcpLastLiveMs={stcpLastLiveMs}
        unirLastLiveMs={unirLastLiveMs}
        favoriteIds={favoriteIds}
        favoriteLineIds={favoriteLineIds}
        onToggleFavorite={handleToggleFavorite}
        onToggleLineFavorite={handleToggleLineFavorite}
        onClose={clearAllSelections}
        onSelectTrain={handleSelectTrain}
        onSelectStation={(id) => {
          const st = stationMap.get(id);
          if (st) handlePickStation(st);
        }}
        onSelectCpTrain={handleSelectCpTrain}
        onSelectCpStation={(id) => {
          const st = cpStationMap.get(id);
          if (st) handlePickCpStation(st);
        }}
        onSelectStcpVehicle={handleSelectStcpVehicle}
        onPickStcpStopById={handlePickStcpStopById}
        onSelectUnirVehicle={handleSelectUnirVehicle}
        onPickUnirStopById={handlePickUnirStopById}
        onCenterOn={handleCenterOn}
        onPlanRouteToStop={handlePlanRouteToStop}
      />

      <BottomBar
        mode={mode}
        theme={theme}
        stcpSource={effectiveStcpSource}
        stcpLastLiveMs={stcpLastLiveMs}
        stcpApiFailed={stcpApiFailed}
        stcpHasActiveSelection={
          visibleStcpLines.size > 0 || Boolean(selectedStcpStopId)
        }
        unirLineCount={unirNetwork?.lines.length ?? 0}
        unirSource={effectiveUnirSource}
        unirLastLiveMs={unirLastLiveMs}
        unirApiFailed={unirApiFailed}
        unirHasActiveSelection={unirHasActive}
        simClockSec={simClockSec}
        is3D={is3D}
        locating={locating}
        onFindNearest={handleFindNearest}
        onToggle3D={handleToggle3D}
        onToggleTheme={handleToggleTheme}
        onCenterPorto={handleCenterPorto}
        visitCount={visitCount}
        onOpenAbout={() => setAboutOpen(true)}
        onOpenPlanner={handleOpenPlanner}
        isSheetOpen={isSheetOpen}
      />

      <AboutModal
        open={aboutOpen}
        visitCount={visitCount}
        onClose={() => setAboutOpen(false)}
      />

      <RoutePlannerModal
        open={plannerOpen}
        stcpNetwork={stcpNetwork}
        unirNetwork={unirNetwork}
        stcpLoading={stcpLoading}
        unirLoading={unirLoading}
        simClockSec={simClockSec}
        initialOrigin={plannerInitialOrigin}
        initialDestination={plannerInitialDest}
        autoGpsOriginNonce={plannerAutoGpsNonce}
        activeAlertStopName={currentAlertStage?.stopName ?? null}
        onClose={() => setPlannerOpen(false)}
        onShowJourneyOnMap={handleShowJourneyOnMap}
        onToggleAlightAlert={handleToggleAlightAlert}
      />

      {activePlannedJourney && !plannerOpen && (() => {
        const j = activePlannedJourney;
        const hasTransfer = j.legs.length > 1;
        const transferStop = hasTransfer ? j.legs[0].toStop : null;
        const finalAlightStop = j.legs[j.legs.length - 1].toStop;
        const modeLabel = (m: TransitMode) =>
          m === "metro" ? "Metro" : m === "cp" ? "CP" : m === "stcp" ? "STCP" : "UNIR";
        return (
          <div
            className={`pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3 ${
              alightAlert ? "top-16 md:top-[4.75rem]" : "top-3 md:top-4"
            }`}
          >
            <div className="pointer-events-auto flex w-full max-w-[390px] flex-col overflow-hidden rounded-2xl border border-black/8 bg-white/95 text-xs shadow-xl backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/95">
              {/* Header row */}
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {j.legs.map((leg, idx) => (
                      <div
                        key={`${leg.mode}-${leg.lineId}-${idx}`}
                        className="flex items-center gap-1"
                      >
                        {idx > 0 && (
                          <span className="text-[10px] font-bold text-slate-400">
                            →
                          </span>
                        )}
                        <span
                          className="inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[10.5px] font-extrabold shadow-xs"
                          style={{
                            backgroundColor: leg.color,
                            color: leg.textColor,
                          }}
                        >
                          {leg.lineLabel}
                        </span>
                      </div>
                    ))}
                    <span className="shrink-0 font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                      ~{j.totalMinutes} min
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[10.5px] font-medium text-slate-600 dark:text-slate-300">
                    {transferStop ? (
                      <>
                        <span className="text-amber-700 dark:text-amber-400 font-bold">
                          Trocar:
                        </span>{" "}
                        {transferStop.name} ·{" "}
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                          Sair:
                        </span>{" "}
                        {finalAlightStop.name}
                      </>
                    ) : (
                      <>
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                          Sair em:
                        </span>{" "}
                        {finalAlightStop.name}
                      </>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setJourneyStepsOpen((v) => !v)}
                    aria-expanded={journeyStepsOpen}
                    className="inline-flex h-7 items-center gap-0.5 rounded-lg bg-sky-50 px-2 text-[10.5px] font-bold text-sky-700 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300"
                  >
                    <span>Passos</span>
                    {journeyStepsOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleAlightAlert(j)}
                    className="h-7 rounded-lg bg-amber-50 px-2 text-[10.5px] font-bold text-amber-800 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300"
                  >
                    {alightAlert ? "Parar" : "Avisar"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      copyRouteLink(
                        `?from=${encodeURIComponent(j.originStop.key)}&to=${encodeURIComponent(j.destinationStop.key)}`
                      )
                    }
                    title="Copiar link da rota"
                    aria-label="Copiar link da rota"
                    className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                      copiedRouteQuery ===
                      `?from=${encodeURIComponent(j.originStop.key)}&to=${encodeURIComponent(j.destinationStop.key)}`
                        ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {copiedRouteQuery ===
                    `?from=${encodeURIComponent(j.originStop.key)}&to=${encodeURIComponent(j.destinationStop.key)}` ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlannerOpen(true)}
                    className="h-7 rounded-lg bg-slate-100 px-2 text-[10.5px] font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Alterar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActivePlannedJourney(null);
                      setJourneyStepsOpen(false);
                    }}
                    aria-label="Fechar rota planeada"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Expanded step-by-step instructions */}
              {journeyStepsOpen && (
                <ol className="thin-scrollbar flex max-h-56 flex-col gap-2 overflow-y-auto border-t border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-[11px] text-slate-700 dark:border-slate-700/80 dark:bg-slate-800/50 dark:text-slate-200">
                  {j.walkAccessM >= 40 && (
                    <li className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                      <Footprints className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Caminhar {formatDistance(j.walkAccessM)} até{" "}
                        <strong>{j.legs[0].fromStop.name}</strong>
                      </span>
                    </li>
                  )}
                  {j.legs.map((leg, idx) => (
                    <li
                      key={`active-step-${idx}`}
                      className="flex items-start justify-between gap-2 rounded-xl bg-white/90 p-2 ring-1 ring-slate-200/70 dark:bg-slate-900/70 dark:ring-slate-700/70"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <span
                          className="mt-0.5 inline-flex h-5 shrink-0 items-center rounded-full px-1.5 text-[10px] font-extrabold"
                          style={{
                            backgroundColor: leg.color,
                            color: leg.textColor,
                          }}
                        >
                          {leg.lineLabel}
                        </span>
                        <div className="min-w-0 leading-snug">
                          <div>
                            Apanhar{" "}
                            <strong>
                              {modeLabel(leg.mode)} {leg.lineLabel}
                            </strong>{" "}
                            em <strong>{leg.fromStop.name}</strong>
                          </div>
                          <div className="mt-0.5">
                            <span className="font-bold text-slate-900 dark:text-white">
                              Sair em {leg.toStop.name}
                            </span>{" "}
                            <span className="text-slate-400">
                              ({leg.stopCount}{" "}
                              {leg.stopCount === 1 ? "paragem" : "paragens"} · ~
                              {leg.durationMin} min)
                            </span>
                          </div>
                          {idx === 0 && hasTransfer && (
                            <div className="mt-0.5 inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                              Trocar aqui
                              {j.transferWalkM >= 40
                                ? ` · ${formatDistance(j.transferWalkM)} a pé`
                                : ""}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleCenterOn(leg.toStop.lng, leg.toStop.lat, 15.2)
                        }
                        title={`Centrar em ${leg.toStop.name}`}
                        aria-label={`Centrar em ${leg.toStop.name}`}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-sky-600 dark:hover:bg-slate-800"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                  {j.walkEgressM >= 40 && (
                    <li className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                      <Footprints className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Caminhar {formatDistance(j.walkEgressM)} até ao destino{" "}
                        <strong>{j.destinationStop.name}</strong>
                      </span>
                    </li>
                  )}
                </ol>
              )}
            </div>
          </div>
        );
      })()}

      {alightAlert && currentAlertStage && (() => {
        const nextStage = alightAlert.stages[alightAlert.stageIndex + 1] ?? null;
        return (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center px-3 md:top-4"
          >
            <div
              className={`pointer-events-auto flex items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-xs shadow-xl backdrop-blur-xl ${
                alightAlert.triggered
                  ? "border-amber-400 bg-amber-500 text-white"
                  : "border-amber-200/90 bg-white/95 text-slate-900 dark:border-amber-800/70 dark:bg-slate-900/95 dark:text-slate-100"
              }`}
            >
              <Bell
                className={`h-4 w-4 shrink-0 ${
                  alightAlert.triggered ? "animate-bounce text-white" : "text-amber-500"
                }`}
              />
              <div className="min-w-0 leading-tight">
                <div className="font-bold">
                  {alightAlert.triggered
                    ? currentAlertStage.isTransfer
                      ? `Trocar agora em ${currentAlertStage.stopName}!`
                      : `Quase a chegar! Sair em ${currentAlertStage.stopName}`
                    : `${currentAlertStage.isTransfer ? "Etapa 1 · Trocar" : "Sair"} em ${currentAlertStage.stopName}`}
                </div>
                <div
                  className={`text-[10.5px] tabular-nums ${
                    alightAlert.triggered ? "text-amber-50" : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  Linha {currentAlertStage.lineLabel}
                  {alightAlert.distanceM !== null
                    ? ` · a ${alightAlert.distanceM} m`
                    : " · a obter GPS…"}
                </div>
              </div>
              {nextStage && (
                <button
                  type="button"
                  onClick={() =>
                    setAlightAlert((cur) =>
                      cur
                        ? {
                            ...cur,
                            stageIndex: cur.stageIndex + 1,
                            distanceM: null,
                            triggered: false,
                          }
                        : null
                    )
                  }
                  className={`shrink-0 rounded-lg px-2 py-1 text-[10.5px] font-bold ${
                    alightAlert.triggered
                      ? "bg-white/25 text-white hover:bg-white/35"
                      : "bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300"
                  }`}
                >
                  Seguinte: {nextStage.stopName} →
                </button>
              )}
              <button
                type="button"
                onClick={() => setAlightAlert(null)}
                aria-label="Cancelar alerta de saída"
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                  alightAlert.triggered
                    ? "hover:bg-white/20"
                    : "text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })()}

      <SplashScreen mapReady={mapReady} />

      {geoNotice && (
        <div className="fixed bottom-20 left-1/2 z-40 -translate-x-1/2 rounded-full border border-amber-200 bg-white/95 px-4 py-2 text-xs font-semibold text-amber-800 shadow-lg backdrop-blur-md dark:border-amber-800 dark:bg-slate-900/95 dark:text-amber-300">
          {geoNotice}
        </div>
      )}

      <NearbyModal
        mode={mode}
        candidates={nearbyCandidates}
        busLineMap={mode === "unir" ? unirNetwork?.lineMap : stcpNetwork?.lineMap}
        onSelect={handleSelectNearbyCandidate}
        onClose={() => setNearbyCandidates([])}
      />
    </main>
  );
}
