import { NextRequest, NextResponse } from "next/server";
import { cpStationIdToIpCode, parseIpDeparturesPayload } from "@/lib/cp-ip";
import type { CpLiveDepartureStatus, CpStationLiveResponse } from "@/types/cp";

const IP_API_BASE =
  "https://servicos.infraestruturasdeportugal.pt/negocios-e-servicos/partidas-chegadas";
const CACHE_TTL_MS = 25_000;
const FETCH_TIMEOUT_MS = 4_000;

const cacheByStation = new Map<
  string,
  { expiresAt: number; payload: CpStationLiveResponse }
>();

function formatLisbonQueryDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Lisbon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const stationId = decodeURIComponent(id || "").trim();
  const ipCode = cpStationIdToIpCode(stationId);
  const now = Date.now();

  if (!ipCode) {
    const empty: CpStationLiveResponse = {
      stationId,
      ipCode: null,
      source: "schedule",
      items: [],
      fetchedAt: new Date(now).toISOString(),
    };
    return NextResponse.json(empty, {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=30",
      },
    });
  }

  const cached = cacheByStation.get(stationId);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(cached.payload, {
      headers: {
        "Cache-Control": "public, s-maxage=25, stale-while-revalidate=15",
      },
    });
  }

  const startStr = formatLisbonQueryDate(new Date(now - 10 * 60_000));
  const endStr = formatLisbonQueryDate(new Date(now + 75 * 60_000));
  const url = `${IP_API_BASE}/${encodeURIComponent(ipCode)}/${encodeURIComponent(startStr)}/${encodeURIComponent(endStr)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "TransportesPortoLive/1.0",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      throw new Error(`IP HTTP ${res.status}`);
    }

    const raw = (await res.json()) as unknown;
    const items: CpLiveDepartureStatus[] = parseIpDeparturesPayload(raw);

    const payload: CpStationLiveResponse = {
      stationId,
      ipCode,
      source: items.length > 0 ? "ip_live" : "schedule",
      items,
      fetchedAt: new Date(now).toISOString(),
    };

    cacheByStation.set(stationId, {
      expiresAt: now + CACHE_TTL_MS,
      payload,
    });

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=25, stale-while-revalidate=15",
      },
    });
  } catch {
    // Silent graceful fallback to official GTFS schedule
    const fallback: CpStationLiveResponse = {
      stationId,
      ipCode,
      source: "schedule",
      items: [],
      fetchedAt: new Date(now).toISOString(),
    };

    cacheByStation.set(stationId, {
      expiresAt: now + CACHE_TTL_MS,
      payload: fallback,
    });

    return NextResponse.json(fallback, {
      headers: {
        "Cache-Control": "public, s-maxage=25, stale-while-revalidate=15",
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}
