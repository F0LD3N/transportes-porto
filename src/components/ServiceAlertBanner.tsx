"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Info, OctagonAlert, X } from "lucide-react";
import type { TransitMode } from "@/types/bus";

export interface ServiceAlert {
  id: string;
  mode: "metro" | "stcp" | "unir" | "all";
  severity?: "info" | "warning" | "critical";
  title: string;
  message: string;
  lines?: string[];
}

const DISMISS_STORAGE_KEY = "transportes_porto_dismissed_alerts_v1";
let cachedAlertsPromise: Promise<ServiceAlert[]> | null = null;

function fetchAlertsOnce(): Promise<ServiceAlert[]> {
  if (!cachedAlertsPromise) {
    cachedAlertsPromise = fetch("/api/alerts")
      .then((res) => (res.ok ? res.json() : []))
      .then((data: unknown) => (Array.isArray(data) ? (data as ServiceAlert[]) : []))
      .catch(() => {
        cachedAlertsPromise = null;
        return [];
      });
  }
  return cachedAlertsPromise;
}

interface ServiceAlertBannerProps {
  mode: TransitMode;
}

export default function ServiceAlertBanner({ mode }: ServiceAlertBannerProps) {
  const [alerts, setAlerts] = useState<ServiceAlert[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(
    () => new Set()
  );

  useEffect(() => {
    let cancelled = false;
    fetchAlertsOnce().then((data) => {
      if (cancelled) return;
      try {
        const saved = sessionStorage.getItem(DISMISS_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as string[];
          if (Array.isArray(parsed)) setDismissedIds(new Set(parsed));
        }
      } catch {
        // Ignore sessionStorage errors
      }
      setAlerts(data);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const visibleAlerts = alerts.filter(
    (alert) =>
      (alert.mode === "all" || alert.mode === mode) &&
      !dismissedIds.has(alert.id)
  );

  if (visibleAlerts.length === 0) return null;

  const alert = visibleAlerts[0];
  const severity = alert.severity ?? "warning";

  const styles =
    severity === "critical"
      ? {
          container:
            "border-red-200/90 bg-red-50/95 text-red-900 shadow-red-950/10 dark:border-red-800/80 dark:bg-red-950/90 dark:text-red-100",
          icon: <OctagonAlert className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />,
          badge: "bg-red-600 text-white",
          close: "text-red-700 hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-900/60",
        }
      : severity === "info"
        ? {
            container:
              "border-sky-200/90 bg-sky-50/95 text-sky-950 shadow-sky-950/10 dark:border-sky-800/80 dark:bg-sky-950/90 dark:text-sky-100",
            icon: <Info className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />,
            badge: "bg-sky-600 text-white",
            close: "text-sky-700 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-900/60",
          }
        : {
            container:
              "border-amber-200/90 bg-amber-50/95 text-amber-950 shadow-amber-950/10 dark:border-amber-800/80 dark:bg-amber-950/90 dark:text-amber-100",
            icon: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />,
            badge: "bg-amber-600 text-white",
            close: "text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/60",
          };

  const handleDismiss = () => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(alert.id);
      try {
        sessionStorage.setItem(DISMISS_STORAGE_KEY, JSON.stringify([...next]));
      } catch {
        // Ignore sessionStorage errors
      }
      return next;
    });
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-30 flex justify-center px-3"
      style={{ top: "max(0.75rem, env(safe-area-inset-top))" }}
    >
      <div
        className={`pointer-events-auto flex w-full max-w-lg items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 shadow-lg backdrop-blur-md ${styles.container}`}
      >
        <div className="mt-0.5">{styles.icon}</div>
        <div className="min-w-0 flex-1 text-xs leading-snug">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold">{alert.title}</span>
            {alert.lines?.map((line) => (
              <span
                key={line}
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${styles.badge}`}
              >
                {line}
              </span>
            ))}
          </div>
          <p className="mt-0.5 opacity-90">{alert.message}</p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Fechar aviso"
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors ${styles.close}`}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
