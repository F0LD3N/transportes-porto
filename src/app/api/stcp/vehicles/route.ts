import { NextResponse } from "next/server";
import type {
  RawLiveStcpVehicle,
  StcpVehiclesApiResponse,
} from "@/types/stcp";

const FIWARE_URL =
  "https://broker.fiware.urbanplatform.portodigital.pt/v2/entities?type=Vehicle&limit=500";
const CACHE_TTL_MS = 20_000;
const FETCH_TIMEOUT_MS = 5_000;
const MAX_AGE_MS = 15 * 60 * 1000;

let memoryCache: {
  expiresAt: number;
  payload: StcpVehiclesApiResponse;
} | null = null;

interface FiwareEntity {
  id?: string;
  annotations?: { value?: string[] };
  bearing?: { value?: number };
  heading?: { value?: number };
  speed?: { value?: number };
  fleetVehicleId?: { value?: string };
  observationDateTime?: { value?: string };
  location?: {
    value?: {
      type?: string;
      coordinates?: [number, number];
    };
  };
}

function parseFiwareEntities(entities: FiwareEntity[]): RawLiveStcpVehicle[] {
  const nowMs = Date.now();
  const result: RawLiveStcpVehicle[] = [];

  for (const e of entities) {
    const coords = e.location?.value?.coordinates;
    if (!coords || coords.length < 2) continue;
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (
      Number.isNaN(lat) ||
      Number.isNaN(lng) ||
      lat < 41.0 ||
      lat > 41.5 ||
      lng < -8.85 ||
      lng > -8.45
    ) {
      continue;
    }

    const observedAt = e.observationDateTime?.value;
    if (observedAt) {
      const obsMs = Date.parse(observedAt);
      if (!Number.isNaN(obsMs) && nowMs - obsMs > MAX_AGE_MS) {
        continue;
      }
    }

    const annotations = e.annotations?.value ?? [];
    let lineId = "";
    let direction: 0 | 1 = 0;

    for (const a of annotations) {
      if (a.startsWith("stcp:route:")) {
        lineId = a.slice("stcp:route:".length).trim().toUpperCase();
      } else if (a.startsWith("stcp:sentido:")) {
        direction = a.endsWith("1") ? 1 : 0;
      }
    }

    if (!lineId) continue;

    const rawBearing =
      typeof e.bearing?.value === "number"
        ? e.bearing.value
        : typeof e.heading?.value === "number"
          ? e.heading.value
          : 0;

    const speedMs = typeof e.speed?.value === "number" ? e.speed.value : 0;
    const fleetId = String(e.fleetVehicleId?.value ?? e.id ?? lineId);

    result.push({
      id: String(e.id ?? `stcp_${lineId}_${fleetId}`),
      fleetId,
      lineId,
      direction,
      lat,
      lng,
      bearing: ((rawBearing % 360) + 360) % 360,
      speedMs: Math.max(0, speedMs),
      observedAt,
    });
  }

  return result;
}

export async function GET() {
  const now = Date.now();
  if (memoryCache && memoryCache.expiresAt > now) {
    return NextResponse.json(memoryCache.payload, {
      headers: {
        "Cache-Control": "public, s-maxage=20, stale-while-revalidate=30",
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

    const vehicles = parseFiwareEntities(entities);
    const payload: StcpVehiclesApiResponse = {
      source: vehicles.length > 0 ? "live_gps" : "schedule_sim",
      fetchedAt: new Date().toISOString(),
      vehicles,
    };

    memoryCache = {
      expiresAt: now + CACHE_TTL_MS,
      payload,
    };

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=20, stale-while-revalidate=30",
      },
    });
  } catch {
    const fallback: StcpVehiclesApiResponse = {
      source: "schedule_sim",
      fetchedAt: new Date().toISOString(),
      vehicles: [],
    };

    memoryCache = {
      expiresAt: now + 10_000,
      payload: fallback,
    };

    return NextResponse.json(fallback, {
      headers: {
        "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20",
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}
