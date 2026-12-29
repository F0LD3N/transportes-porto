import { NextResponse } from "next/server";
import { parseFiwareEntities, type FiwareEntity } from "@/lib/fiware-parser";
import type { BusVehiclesApiResponse } from "@/types/bus";

const FIWARE_URL =
  "https://broker.fiware.urbanplatform.portodigital.pt/v2/entities?type=Vehicle&limit=500";
const CACHE_TTL_MS = 10_000;
const STALE_FALLBACK_MAX_AGE_MS = 60_000;
const ERROR_CACHE_TTL_MS = 5_000;
const FETCH_TIMEOUT_MS = 5_000;

let memoryCache: {
  expiresAt: number;
  payload: BusVehiclesApiResponse;
} | null = null;

let lastGoodCache: {
  fetchedAtMs: number;
  payload: BusVehiclesApiResponse;
} | null = null;

export async function GET() {
  const now = Date.now();
  if (memoryCache && memoryCache.expiresAt > now) {
    return NextResponse.json(memoryCache.payload, {
      headers: {
        "Cache-Control": "public, s-maxage=10, stale-while-revalidate=5",
      },
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(FIWARE_URL, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      cache: "no-store",
    });

    if (!res.ok) {
      throw new Error(`FIWARE HTTP ${res.status}`);
    }

    const entities = (await res.json()) as FiwareEntity[];
    if (!Array.isArray(entities)) {
      throw new Error("FIWARE payload is not an array");
    }

    const vehicles = parseFiwareEntities(entities, now);
    if (vehicles.length > 0) {
      const payload: BusVehiclesApiResponse = {
        source: "live_gps",
        fetchedAt: new Date(now).toISOString(),
        vehicles,
      };
      lastGoodCache = { fetchedAtMs: now, payload };
      memoryCache = { expiresAt: now + CACHE_TTL_MS, payload };

      return NextResponse.json(payload, {
        headers: {
          "Cache-Control": "public, s-maxage=10, stale-while-revalidate=5",
        },
      });
    }

    // Empty live feed — reuse recent good snapshot before falling back to sim
    if (
      lastGoodCache &&
      now - lastGoodCache.fetchedAtMs < STALE_FALLBACK_MAX_AGE_MS
    ) {
      const stalePayload: BusVehiclesApiResponse = {
        ...lastGoodCache.payload,
        stale: true,
      };
      memoryCache = { expiresAt: now + ERROR_CACHE_TTL_MS, payload: stalePayload };
      return NextResponse.json(stalePayload, {
        headers: {
          "Cache-Control": "public, s-maxage=5, stale-while-revalidate=5",
        },
      });
    }

    const fallback: BusVehiclesApiResponse = {
      source: "schedule_sim",
      fetchedAt: new Date(now).toISOString(),
      vehicles: [],
    };
    memoryCache = { expiresAt: now + ERROR_CACHE_TTL_MS, payload: fallback };
    return NextResponse.json(fallback, {
      headers: {
        "Cache-Control": "public, s-maxage=5, stale-while-revalidate=10",
      },
    });
  } catch {
    if (
      lastGoodCache &&
      now - lastGoodCache.fetchedAtMs < STALE_FALLBACK_MAX_AGE_MS
    ) {
      const stalePayload: BusVehiclesApiResponse = {
        ...lastGoodCache.payload,
        stale: true,
      };
      memoryCache = { expiresAt: now + ERROR_CACHE_TTL_MS, payload: stalePayload };
      return NextResponse.json(stalePayload, {
        headers: {
          "Cache-Control": "public, s-maxage=5, stale-while-revalidate=5",
        },
      });
    }

    const fallback: BusVehiclesApiResponse = {
      source: "schedule_sim",
      fetchedAt: new Date(now).toISOString(),
      vehicles: [],
    };
    memoryCache = { expiresAt: now + ERROR_CACHE_TTL_MS, payload: fallback };
    return NextResponse.json(fallback, {
      headers: {
        "Cache-Control": "public, s-maxage=5, stale-while-revalidate=10",
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}
