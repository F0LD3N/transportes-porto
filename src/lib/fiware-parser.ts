import type { RawLiveBusVehicle } from "@/types/bus";

const MAX_AGE_MS = 15 * 60 * 1000;

export interface FiwareEntity {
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

export function parseFiwareEntities(
  entities: FiwareEntity[],
  nowMs: number = Date.now()
): RawLiveBusVehicle[] {
  const result: RawLiveBusVehicle[] = [];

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
