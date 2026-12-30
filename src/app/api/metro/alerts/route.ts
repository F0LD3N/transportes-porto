import { NextResponse } from "next/server";
import alertsRaw from "@/data/alerts.json";
import { parseMetroAlertsFromHtml, type MetroLineAlert } from "@/lib/metro-alerts";
import { ALL_LINE_IDS, type LineId } from "@/types/metro";

const MDP_SITE_URL = "https://www.metrodoporto.pt/";
const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes
const FETCH_TIMEOUT_MS = 4_000;

let cache: {
  expiresAt: number;
  alerts: MetroLineAlert[];
} | null = null;

function getLocalMetroAlerts(): MetroLineAlert[] {
  if (!Array.isArray(alertsRaw)) return [];
  const out: MetroLineAlert[] = [];
  for (const raw of alertsRaw as Array<{
    id?: string;
    mode?: string;
    severity?: "info" | "warning" | "critical";
    title?: string;
    message?: string;
    lines?: string[];
  }>) {
    if (!raw || (raw.mode !== "metro" && raw.mode !== "all")) continue;
    if (!raw.id || !raw.title || !raw.message) continue;
    const validLines = Array.isArray(raw.lines)
      ? raw.lines
          .map((l) => l.toUpperCase() as LineId)
          .filter((l) => ALL_LINE_IDS.includes(l))
      : [...ALL_LINE_IDS];
    if (validLines.length === 0) continue;
    out.push({
      id: raw.id,
      title: raw.title,
      message: raw.message,
      lines: validLines,
      severity: raw.severity ?? "warning",
      source: "local",
    });
  }
  return out;
}

export async function GET() {
  const now = Date.now();
  if (cache && cache.expiresAt > now) {
    return NextResponse.json(
      { alerts: cache.alerts, fetchedAt: new Date(now).toISOString() },
      {
        headers: {
          "Cache-Control": "public, s-maxage=180, stale-while-revalidate=60",
        },
      }
    );
  }

  const localAlerts = getLocalMetroAlerts();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(MDP_SITE_URL, {
      signal: controller.signal,
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "TransportesPortoLive/1.0",
      },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`MDP HTTP ${res.status}`);
    const html = await res.text();
    const official = parseMetroAlertsFromHtml(html);
    const merged = [...localAlerts, ...official];

    cache = { expiresAt: now + CACHE_TTL_MS, alerts: merged };
    return NextResponse.json(
      { alerts: merged, fetchedAt: new Date(now).toISOString() },
      {
        headers: {
          "Cache-Control": "public, s-maxage=180, stale-while-revalidate=60",
        },
      }
    );
  } catch {
    cache = { expiresAt: now + 60_000, alerts: localAlerts };
    return NextResponse.json(
      { alerts: localAlerts, fetchedAt: new Date(now).toISOString() },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=60",
        },
      }
    );
  } finally {
    clearTimeout(timeout);
  }
}
