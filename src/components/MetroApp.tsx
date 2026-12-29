"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";
import Image from "next/image";
import type { BusNetwork } from "@/lib/bus-engine";
import {
  getLineBounds,
  getLocalDaySeconds,
  getUpcomingDepartures,
  haversineMeters,
  lineMap,
  PORTO_CENTER,
  stationMap,
  stations,
} from "@/lib/metro-engine";
import { loadStcpNetwork } from "@/lib/stcp-loader";
import { loadUnirNetwork } from "@/lib/unir-loader";
import Sidebar, { type FavoriteEntry } from "@/components/Sidebar";
import BottomBar from "@/components/BottomBar";
import DetailPanel from "@/components/DetailPanel";
import NearbyModal, { type NearbyCandidate } from "@/components/NearbyModal";
import ServiceAlertBanner from "@/components/ServiceAlertBanner";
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

export default function MetroApp() {
  const [mode, setMode] = useState<TransitMode>("metro");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [visibleLines, setVisibleLines] = useState<Set<LineId>>(
    () => new Set(ALL_LINE_IDS)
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
        const preferredDark =
          storedTheme === "dark" ||
          (!storedTheme &&
            window.matchMedia?.("(prefers-color-scheme: dark)").matches);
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

      try {
        const params = new URLSearchParams(window.location.search);
        const modeParam = params.get("mode")?.toLowerCase();
        const lineParam = params.get("line")?.trim();
        const stationParam = params.get("station")?.trim();
        const stopParam = params.get("stop")?.trim();

        if (modeParam === "unir") {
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
    return () => {
      cancelled = true;
    };
  }, [mode, stcpNetwork, unirNetwork]);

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
    () => new Set(favorites.filter((f) => f.mode === mode).map((f) => f.id)),
    [favorites, mode]
  );

  const handleToggleFavorite = useCallback(
    (id: string, name: string, code?: string) => {
      setFavorites((prev) => {
        const exists = prev.some((f) => f.mode === mode && f.id === id);
        const next = exists
          ? prev.filter((f) => !(f.mode === mode && f.id === id))
          : [{ id, mode, name, code }, ...prev];
        try {
          localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    },
    [mode]
  );

  // Poll /api/stcp/vehicles every 10s ONLY when in STCP mode, tab is visible, and lines/stop are active
  const stcpPollingNeeded =
    mode === "stcp" &&
    (visibleStcpLines.size > 0 || Boolean(selectedStcpStopId));

  useEffect(() => {
    if (!stcpPollingNeeded) return;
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
          const parsedMs = Date.parse(data.fetchedAt);
          const effectiveLiveMs = Number.isNaN(parsedMs) ? Date.now() : parsedMs;
          setStcpApiSource("live_gps");
          setStcpFetchedAtMs(Date.now());
          setStcpLastLiveMs(effectiveLiveMs);
          setStcpApiFailed(Boolean(data.stale));
          setLiveStcpVehicles(data.vehicles);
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
    const interval = setInterval(fetchStcp, 10_000);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [stcpPollingNeeded]);

  // Poll /api/unir/vehicles when in UNIR mode (10s when active selection, 20s when browsing sidebar)
  const unirHasActive =
    visibleUnirLines.size > 0 || Boolean(selectedUnirStopId);
  const unirPollIntervalMs = unirHasActive ? 10_000 : 20_000;

  useEffect(() => {
    if (mode !== "unir") return;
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
          const parsedMs = Date.parse(data.fetchedAt);
          const effectiveLiveMs = Number.isNaN(parsedMs) ? Date.now() : parsedMs;
          setUnirApiSource("live_gps");
          setUnirFetchedAtMs(Date.now());
          setUnirLastLiveMs(effectiveLiveMs);
          setUnirApiFailed(Boolean(data.stale));
          setLiveUnirVehicles(data.vehicles);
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
  }, [mode, unirPollIntervalMs]);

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

  const handleChangeMode = useCallback(
    (nextMode: TransitMode) => {
      setMode(nextMode);
      clearAllSelections();
      setFocusedMetroLineId(null);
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
    [clearAllSelections, activeTrains, triggerFlyTo]
  );

  const handleSelectStcpVehicle = useCallback(
    (vehicleId: string) => {
      clearAllSelections();
      setSelectedStcpVehicleId(vehicleId);
      setFollowingVehicleId(vehicleId);
      const v = activeStcpVehicles.find((b) => b.id === vehicleId);
      if (v) {
        setSelectedStcpLineId(v.lineId);
        triggerFlyTo(v.lng, v.lat, 17.1, true, 60, (v.bearing + 25) % 360);
      }
    },
    [clearAllSelections, activeStcpVehicles, triggerFlyTo]
  );

  const handleSelectUnirVehicle = useCallback(
    (vehicleId: string) => {
      clearAllSelections();
      setSelectedUnirVehicleId(vehicleId);
      setFollowingVehicleId(vehicleId);
      const v = activeUnirVehicles.find((b) => b.id === vehicleId);
      if (v) {
        setSelectedUnirLineId(v.lineId);
        triggerFlyTo(v.lng, v.lat, 17.1, true, 60, (v.bearing + 25) % 360);
      }
    },
    [clearAllSelections, activeUnirVehicles, triggerFlyTo]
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
      } else if (mode === "stcp") {
        handlePickStcpStopById(item.id);
      } else {
        handlePickUnirStopById(item.id);
      }
    },
    [mode, handlePickStation, handlePickStcpStopById, handlePickUnirStopById]
  );

  const handlePickFavorite = useCallback(
    (fav: FavoriteEntry) => {
      if (fav.mode === "metro") {
        const st = stationMap.get(fav.id);
        if (st) handlePickStation(st);
      } else if (fav.mode === "stcp") {
        handlePickStcpStopById(fav.id);
      } else {
        handlePickUnirStopById(fav.id);
      }
    },
    [handlePickStation, handlePickStcpStopById, handlePickUnirStopById]
  );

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
      selectedTrainId ?? selectedStcpVehicleId ?? selectedUnirVehicleId;
    if (!activeId) return;
    if (followingVehicleId === activeId) {
      setFollowingVehicleId(null);
      return;
    }
    setFollowingVehicleId(activeId);
    const target = selectedTrain ?? selectedStcpVehicle ?? selectedUnirVehicle;
    if (target) {
      triggerFlyTo(
        target.lng,
        target.lat,
        17.1,
        true,
        60,
        (target.bearing + 25) % 360
      );
    }
  }, [
    selectedTrainId,
    selectedStcpVehicleId,
    selectedUnirVehicleId,
    followingVehicleId,
    selectedTrain,
    selectedStcpVehicle,
    selectedUnirVehicle,
    triggerFlyTo,
  ]);

  const handleShowFullLine = useCallback(() => {
    setFollowingVehicleId(null);
    if (selectedTrain) {
      const lid = selectedTrain.lineId;
      setSelectedTrainId(null);
      setFocusedMetroLineId(lid);
      setVisibleLines(new Set([lid]));
      triggerFitBounds(getLineBounds(lid));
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
    } else if (selectedStcpLineId) {
      triggerFitBounds(stcpNetwork?.getLineBounds(selectedStcpLineId) ?? null);
    } else if (selectedUnirLineId) {
      triggerFitBounds(unirNetwork?.getLineBounds(selectedUnirLineId) ?? null);
    }
  }, [
    selectedTrain,
    selectedStcpVehicle,
    selectedUnirVehicle,
    focusedMetroLineId,
    selectedStcpLineId,
    selectedUnirLineId,
    stcpNetwork,
    unirNetwork,
    triggerFitBounds,
  ]);

  const handleBackFromVehicle = useCallback(() => {
    setFollowingVehicleId(null);
    setSelectedTrainId(null);
    setSelectedStcpVehicleId(null);
    setSelectedUnirVehicleId(null);
  }, []);

  const stcpVehiclesAtStop = useMemo(() => {
    if (!selectedStcpStop) return [];
    return activeStcpVehicles.filter((v) =>
      selectedStcpStop.lines.includes(v.lineId)
    );
  }, [selectedStcpStop, activeStcpVehicles]);

  const unirVehiclesAtStop = useMemo(() => {
    if (!selectedUnirStop) return [];
    return activeUnirVehicles.filter((v) =>
      selectedUnirStop.lines.includes(v.lineId)
    );
  }, [selectedUnirStop, activeUnirVehicles]);

  const stcpVehiclesOnLine = useMemo(() => {
    if (!selectedStcpLine) return [];
    return activeStcpVehicles.filter((v) => v.lineId === selectedStcpLine.id);
  }, [selectedStcpLine, activeStcpVehicles]);

  const unirVehiclesOnLine = useMemo(() => {
    if (!selectedUnirLine) return [];
    return activeUnirVehicles.filter((v) => v.lineId === selectedUnirLine.id);
  }, [selectedUnirLine, activeUnirVehicles]);

  const upcomingDepartures = useMemo(() => {
    if (!selectedStationId || simClockSec === null) return [];
    return getUpcomingDepartures(selectedStationId, simClockSec, visibleLines, 3);
  }, [selectedStationId, simClockSec, visibleLines]);

  const isSheetOpen = Boolean(
    selectedStation ||
      selectedTrain ||
      focusedMetroLine ||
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
        theme={theme}
        visibleLines={visibleLines}
        visibleStcpLines={visibleStcpLines}
        visibleUnirLines={visibleUnirLines}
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
        selectedStcpVehicleId={selectedStcpVehicleId}
        selectedStcpStopId={selectedStcpStopId}
        selectedUnirVehicleId={selectedUnirVehicleId}
        selectedUnirStopId={selectedUnirStopId}
        followingVehicleId={followingVehicleId}
        userLocation={userLocation}
        is3D={is3D}
        flyToRequest={flyToRequest}
        fitBoundsRequest={fitBoundsRequest}
        onSelectStation={handleSelectStation}
        onSelectTrain={handleSelectTrain}
        onSelectStcpVehicle={handleSelectStcpVehicle}
        onSelectStcpStop={handleSelectStcpStop}
        onSelectUnirVehicle={handleSelectUnirVehicle}
        onSelectUnirStop={handleSelectUnirStop}
        onStopFollowing={handleStopFollowing}
        onClearSelection={clearAllSelections}
        onTick={handleTick}
        onStcpTick={handleStcpTick}
        onUnirTick={handleUnirTick}
      />

      <Sidebar
        mode={mode}
        searchInputRef={searchInputRef}
        onSearchFocus={handleSearchFocus}
        favorites={favorites}
        onPickFavorite={handlePickFavorite}
        onChangeMode={handleChangeMode}
        activeTrainCount={activeTrains.length}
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
        stcpNetwork={stcpNetwork}
        stcpLoading={stcpLoading}
        activeStcpCount={activeStcpVehicles.length}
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
              followingVehicleId === selectedStcpVehicleId ||
              followingVehicleId === selectedUnirVehicleId)
        )}
        onToggleFollow={handleToggleFollow}
        onShowFullLine={handleShowFullLine}
        onBackFromVehicle={handleBackFromVehicle}
        onClearFocusedLine={
          mode === "metro"
            ? handleClearFocusedMetroLine
            : mode === "stcp"
              ? handleClearFocusedStcpLine
              : handleClearFocusedUnirLine
        }
        onFitFocusedLine={() => {
          if (mode === "metro" && focusedMetroLineId) {
            handleFitMetroLine(focusedMetroLineId);
          } else if (mode === "stcp" && selectedStcpLineId) {
            handleFitStcpLine(selectedStcpLineId);
          } else if (mode === "unir" && selectedUnirLineId) {
            handleFitUnirLine(selectedUnirLineId);
          }
        }}
        onFocusMetroLine={handleFocusMetroLine}
        onFocusStcpLine={handleFocusStcpLine}
        onFocusUnirLine={handleFocusUnirLine}
        favoriteIds={favoriteIds}
        onToggleFavorite={handleToggleFavorite}
        onClose={clearAllSelections}
        onSelectTrain={handleSelectTrain}
        onSelectStation={(id) => {
          const st = stationMap.get(id);
          if (st) handlePickStation(st);
        }}
        onSelectStcpVehicle={handleSelectStcpVehicle}
        onPickStcpStopById={handlePickStcpStopById}
        onSelectUnirVehicle={handleSelectUnirVehicle}
        onPickUnirStopById={handlePickUnirStopById}
        onCenterOn={handleCenterOn}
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
        isSheetOpen={isSheetOpen}
      />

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
