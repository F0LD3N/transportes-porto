"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  Bell,
  BellOff,
  Check,
  Clock,
  Footprints,
  Link2,
  Loader2,
  Map as MapIcon,
  Navigation,
  Route,
  Search,
  X,
} from "lucide-react";
import { useCopyLink } from "@/hooks/useCopyLink";
import type { BusNetwork } from "@/lib/bus-engine";
import type { StcpGroupId } from "@/types/stcp";
import type { UnirGroupId } from "@/types/unir";
import { formatDistance } from "@/lib/metro-engine";
import { haversineMeters } from "@/lib/geo";
import {
  buildPlannerStops,
  planJourney,
  searchPlannerStops,
  type PlannedJourney,
  type PlannerStop,
} from "@/lib/route-planner";
import type { TransitMode } from "@/types/bus";

const MODE_BADGE: Record<TransitMode, { label: string; cls: string }> = {
  metro: {
    label: "Metro",
    cls: "bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300",
  },
  cp: {
    label: "CP",
    cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300",
  },
  stcp: {
    label: "STCP",
    cls: "bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300",
  },
  unir: {
    label: "UNIR",
    cls: "bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300",
  },
};

interface RoutePlannerModalProps {
  open: boolean;
  stcpNetwork: BusNetwork<StcpGroupId> | null;
  unirNetwork: BusNetwork<UnirGroupId> | null;
  stcpLoading: boolean;
  unirLoading: boolean;
  simClockSec?: number | null;
  initialOrigin?: PlannerStop | null;
  initialDestination?: PlannerStop | null;
  autoGpsOriginNonce?: number;
  activeAlertStopName: string | null;
  onClose: () => void;
  onShowJourneyOnMap: (journey: PlannedJourney) => void;
  onToggleAlightAlert: (journey: PlannedJourney) => void;
}

export default function RoutePlannerModal({
  open,
  stcpNetwork,
  unirNetwork,
  stcpLoading,
  unirLoading,
  simClockSec = null,
  initialOrigin = null,
  initialDestination = null,
  autoGpsOriginNonce = 0,
  activeAlertStopName,
  onClose,
  onShowJourneyOnMap,
  onToggleAlightAlert,
}: RoutePlannerModalProps) {
  const { copiedQuery, copyLink } = useCopyLink();
  const [origin, setOrigin] = useState<PlannerStop | null>(null);
  const [destination, setDestination] = useState<PlannerStop | null>(null);
  const [originQuery, setOriginQuery] = useState("");
  const [destQuery, setDestQuery] = useState("");
  const [activeField, setActiveField] = useState<"origin" | "dest" | null>("origin");
  const [locatingOrigin, setLocatingOrigin] = useState(false);
  const lastAutoGpsNonceRef = useRef(0);

  const allStops = useMemo(
    () => (open ? buildPlannerStops(stcpNetwork, unirNetwork) : []),
    [open, stcpNetwork, unirNetwork]
  );

  useEffect(() => {
    if (!open) return;
    if (initialOrigin) {
      setOrigin(initialOrigin);
      setOriginQuery(initialOrigin.name);
    }
    if (initialDestination) {
      setDestination(initialDestination);
      setDestQuery(initialDestination.name);
      if (initialOrigin) setActiveField(null);
      else setActiveField("origin");
    }
  }, [open, initialOrigin, initialDestination]);

  const originSuggestions = useMemo(
    () =>
      activeField === "origin"
        ? searchPlannerStops(allStops, originQuery, 10)
        : [],
    [activeField, allStops, originQuery]
  );

  const destSuggestions = useMemo(
    () =>
      activeField === "dest" ? searchPlannerStops(allStops, destQuery, 10) : [],
    [activeField, allStops, destQuery]
  );

  const journeys = useMemo(() => {
    if (!open || !origin || !destination) return [];
    return planJourney(origin, destination, stcpNetwork, unirNetwork, simClockSec);
  }, [open, origin, destination, stcpNetwork, unirNetwork, simClockSec]);

  const handleUseGpsOrigin = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation || allStops.length === 0) {
      return;
    }
    setLocatingOrigin(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingOrigin(false);
        const { latitude, longitude } = pos.coords;
        let best: PlannerStop | null = null;
        let bestDist = Infinity;
        for (const st of allStops) {
          const d = haversineMeters(longitude, latitude, st.lng, st.lat);
          if (d < bestDist) {
            bestDist = d;
            best = st;
          }
        }
        if (best) {
          setOrigin(best);
          setOriginQuery(best.name);
          setActiveField((cur) => (cur === "origin" ? (destination ? null : "dest") : cur));
        }
      },
      () => {
        setLocatingOrigin(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, [allStops, destination]);

  useEffect(() => {
    if (!open || autoGpsOriginNonce === 0 || autoGpsOriginNonce === lastAutoGpsNonceRef.current) {
      return;
    }
    if (allStops.length === 0) return;
    lastAutoGpsNonceRef.current = autoGpsOriginNonce;
    if (!initialOrigin) {
      const raf = requestAnimationFrame(() => handleUseGpsOrigin());
      return () => cancelAnimationFrame(raf);
    }
  }, [open, autoGpsOriginNonce, allStops.length, initialOrigin, handleUseGpsOrigin]);

  if (!open) return null;

  const shareQuery =
    origin && destination
      ? `?from=${encodeURIComponent(origin.key)}&to=${encodeURIComponent(destination.key)}`
      : null;
  const isCopied = shareQuery !== null && copiedQuery === shareQuery;

  const handleSwap = () => {
    setOrigin(destination);
    setDestination(origin);
    setOriginQuery(destination?.name ?? "");
    setDestQuery(origin?.name ?? "");
  };

  const renderSuggestions = (
    items: PlannerStop[],
    onPick: (stop: PlannerStop) => void
  ) => (
    <div className="thin-scrollbar mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-slate-200/80 bg-white/95 shadow-sm dark:border-slate-700/80 dark:bg-slate-900">
      {items.length === 0 ? (
        <div className="px-3 py-3 text-center text-xs text-slate-400">
          Nenhuma paragem ou estação encontrada.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((st) => {
            const badge = MODE_BADGE[st.mode];
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => onPick(st)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {st.name}
                    </span>
                  </div>
                </div>
                {st.code && (
                  <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-400">
                    {st.code}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-2 backdrop-blur-xs sm:items-center sm:p-4 dark:bg-black/60"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Planeador de viagem"
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-black/8 bg-white/97 text-slate-900 shadow-2xl backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/97 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-4 py-3 dark:border-slate-700/80">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-100 text-sky-600 dark:bg-sky-950/70 dark:text-sky-400">
              <Route className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold leading-tight">
                Planeador A → B
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Metro · CP · STCP · UNIR
                {stcpLoading || unirLoading ? " · a carregar redes…" : ""}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {shareQuery && (
              <button
                type="button"
                onClick={() => copyLink(shareQuery)}
                aria-label={isCopied ? "Link da rota copiado" : "Copiar link da rota"}
                title={isCopied ? "Link copiado!" : "Partilhar rota"}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  isCopied
                    ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400"
                    : "text-slate-400 hover:bg-slate-100 hover:text-sky-600 dark:hover:bg-slate-800"
                }`}
              >
                {isCopied ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar planeador"
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Inputs */}
        <div className="shrink-0 border-b border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-emerald-600" />
                <input
                  type="text"
                  value={originQuery}
                  onFocus={() => setActiveField("origin")}
                  onChange={(e) => {
                    setOriginQuery(e.target.value);
                    setOrigin(null);
                    setActiveField("origin");
                  }}
                  placeholder="Origem (estação ou paragem)…"
                  aria-label="Origem"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white pr-16 pl-8 text-xs font-medium outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleUseGpsOrigin}
                  disabled={locatingOrigin}
                  title="Usar paragem mais próxima (GPS)"
                  aria-label="Usar localização atual como origem"
                  className="absolute right-1.5 flex h-6 items-center gap-1 rounded-lg bg-slate-100 px-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                >
                  {locatingOrigin ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Navigation className="h-3 w-3 text-sky-600" />
                  )}
                  GPS
                </button>
              </div>

              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-rose-500" />
                <input
                  type="text"
                  value={destQuery}
                  onFocus={() => setActiveField("dest")}
                  onChange={(e) => {
                    setDestQuery(e.target.value);
                    setDestination(null);
                    setActiveField("dest");
                  }}
                  placeholder="Destino (estação ou paragem)…"
                  aria-label="Destino"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-white pr-8 pl-8 text-xs font-medium outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                {destQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setDestQuery("");
                      setDestination(null);
                      setActiveField("dest");
                    }}
                    aria-label="Limpar destino"
                    className="absolute right-2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleSwap}
              title="Inverter origem e destino"
              aria-label="Inverter origem e destino"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <ArrowUpDown className="h-4 w-4" />
            </button>
          </div>

          {activeField === "origin" &&
            renderSuggestions(originSuggestions, (st) => {
              setOrigin(st);
              setOriginQuery(st.name);
              setActiveField(destination ? null : "dest");
            })}

          {activeField === "dest" &&
            renderSuggestions(destSuggestions, (st) => {
              setDestination(st);
              setDestQuery(st.name);
              setActiveField(null);
            })}
        </div>

        {/* Results */}
        <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {!origin || !destination ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
              Escolha uma <strong>origem</strong> e um <strong>destino</strong>{" "}
              para ver os percursos diretos ou com 1 transbordo entre Metro, CP,
              STCP e UNIR.
            </div>
          ) : origin.key === destination.key ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-center text-xs text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300">
              A origem e o destino são iguais. Escolha duas paragens diferentes.
            </div>
          ) : journeys.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-400">
              Não foi encontrada ligação direta nem com 1 transbordo entre{" "}
              <strong>{origin.name}</strong> e{" "}
              <strong>{destination.name}</strong>.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {journeys.map((j) => {
                const targetStop =
                  j.legs.length > 1 ? j.legs[0].toStop : j.legs[0].toStop;
                const isAlertActive =
                  activeAlertStopName !== null &&
                  activeAlertStopName === targetStop.name;
                return (
                  <div
                    key={j.id}
                    className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-xs dark:border-slate-700/80 dark:bg-slate-800/70"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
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
                              className="inline-flex h-5 items-center rounded-full px-2 text-[10.5px] font-extrabold shadow-xs"
                              style={{
                                backgroundColor: leg.color,
                                color: leg.textColor,
                              }}
                            >
                              {leg.lineLabel}
                            </span>
                          </div>
                        ))}
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                          {j.transfers === 0
                            ? "Direto"
                            : "1 transbordo"}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-sm font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                        ~{j.totalMinutes} min
                      </span>
                    </div>

                    {j.nextDepartureClock && j.estimatedArrivalClock && (
                      <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 tabular-nums dark:bg-emerald-950/60 dark:text-emerald-300">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>
                          Próx. em{" "}
                          {j.nextDepartureSec !== undefined && j.nextDepartureSec < 60
                            ? "breve"
                            : `${Math.max(1, Math.round((j.nextDepartureSec ?? 0) / 60))} min`}{" "}
                          ({j.nextDepartureClock}) → chegada ~{j.estimatedArrivalClock}
                        </span>
                      </div>
                    )}

                    <ol className="mt-2.5 flex flex-col gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      {j.walkAccessM >= 40 && (
                        <li className="flex items-center gap-1.5 text-slate-500">
                          <Footprints className="h-3 w-3 shrink-0" />
                          <span>
                            Caminhar {formatDistance(j.walkAccessM)} até{" "}
                            <strong>{j.legs[0].fromStop.name}</strong>
                          </span>
                        </li>
                      )}
                      {j.legs.map((leg, idx) => (
                        <li
                          key={`step-${idx}`}
                          className="flex items-start gap-1.5"
                        >
                          <span
                            className="mt-1 h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: leg.color }}
                          />
                          <div className="min-w-0 leading-snug">
                            Apanhar{" "}
                            <strong>
                              {MODE_BADGE[leg.mode].label} {leg.lineLabel}
                            </strong>{" "}
                            em <strong>{leg.fromStop.name}</strong> → sair em{" "}
                            <strong>{leg.toStop.name}</strong>{" "}
                            <span className="text-slate-400">
                              ({leg.stopCount}{" "}
                              {leg.stopCount === 1 ? "paragem" : "paragens"} · ~
                              {leg.durationMin} min)
                            </span>
                            {idx === 0 && j.legs.length > 1 && (
                              <span className="ml-1 font-semibold text-amber-600 dark:text-amber-400">
                                · trocar aqui
                                {j.transferWalkM >= 40
                                  ? ` (${formatDistance(j.transferWalkM)} a pé)`
                                  : ""}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                      {j.walkEgressM >= 40 && (
                        <li className="flex items-center gap-1.5 text-slate-500">
                          <Footprints className="h-3 w-3 shrink-0" />
                          <span>
                            Caminhar {formatDistance(j.walkEgressM)} até{" "}
                            <strong>{destination.name}</strong>
                          </span>
                        </li>
                      )}
                    </ol>

                    <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onShowJourneyOnMap(j)}
                        className="flex h-8 items-center justify-center gap-1.5 rounded-xl bg-slate-100 text-[11px] font-bold text-slate-800 hover:bg-slate-200 active:scale-95 dark:bg-slate-700/80 dark:text-slate-100 dark:hover:bg-slate-700"
                      >
                        <MapIcon className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                        Ver no mapa
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleAlightAlert(j)}
                        className={`flex h-8 items-center justify-center gap-1.5 rounded-xl text-[11px] font-bold transition-colors active:scale-95 ${
                          isAlertActive
                            ? "bg-amber-500 text-white hover:bg-amber-600"
                            : "bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800"
                        }`}
                      >
                        {isAlertActive ? (
                          <>
                            <BellOff className="h-3.5 w-3.5" />
                            Cancelar alerta
                          </>
                        ) : (
                          <>
                            <Bell className="h-3.5 w-3.5" />
                            Avisar ao sair
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
