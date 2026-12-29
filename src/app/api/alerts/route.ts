import { NextResponse } from "next/server";
import alertsRaw from "@/data/alerts.json";

export interface ServiceAlertPayload {
  id: string;
  mode: "metro" | "stcp" | "unir" | "all";
  severity?: "info" | "warning" | "critical";
  title: string;
  message: string;
  lines?: string[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4_000;

let alertsCache: {
  expiresAt: number;
  items: ServiceAlertPayload[];
} | null = null;

function isValidAlert(item: unknown): item is ServiceAlertPayload {
  if (!item || typeof item !== "object") return false;
  const a = item as Record<string, unknown>;
  return (
    typeof a.id === "string" &&
    (a.mode === "metro" ||
      a.mode === "stcp" ||
      a.mode === "unir" ||
      a.mode === "all") &&
    typeof a.title === "string" &&
    typeof a.message === "string"
  );
}

export async function GET() {
  const now = Date.now();
  if (alertsCache && alertsCache.expiresAt > now) {
    return NextResponse.json(alertsCache.items, {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60",
      },
    });
  }

  const baseAlerts = Array.isArray(alertsRaw)
    ? (alertsRaw as unknown[]).filter(isValidAlert)
    : [];

  const feedUrl = process.env.ALERTS_FEED_URL;
  if (!feedUrl) {
    alertsCache = { expiresAt: now + CACHE_TTL_MS, items: baseAlerts };
    return NextResponse.json(baseAlerts, {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60",
      },
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(feedUrl, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Alerts feed HTTP ${res.status}`);
    const remote = (await res.json()) as unknown;
    const remoteAlerts = Array.isArray(remote) ? remote.filter(isValidAlert) : [];
    const merged = [...baseAlerts, ...remoteAlerts];
    alertsCache = { expiresAt: now + CACHE_TTL_MS, items: merged };
    return NextResponse.json(merged, {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60",
      },
    });
  } catch {
    alertsCache = { expiresAt: now + 60_000, items: baseAlerts };
    return NextResponse.json(baseAlerts, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=60",
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}
