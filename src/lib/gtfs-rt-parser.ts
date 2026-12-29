import type { RawLiveBusVehicle } from "@/types/bus";

const AMP_MIN_LAT = 40.7;
const AMP_MAX_LAT = 41.6;
const AMP_MIN_LNG = -9.0;
const AMP_MAX_LNG = -8.0;
const MAX_AGE_SEC = 5 * 60;
const MAX_SPEED_MS = 30;

const utf8Decoder = new TextDecoder("utf-8", { fatal: false });

interface ProtoField {
  fieldNumber: number;
  wireType: number;
  varint?: bigint;
  bytes?: Uint8Array;
  float32?: number;
}

const ZERO = BigInt(0);
const SEVEN = BigInt(7);
const SIXTY_THREE = BigInt(63);
const MASK_UINT32 = BigInt(0xffffffff);

function readVarintBigInt(
  buf: Uint8Array,
  startPos: number,
  endPos: number
): { value: bigint; nextPos: number } | null {
  let result = ZERO;
  let shift = ZERO;
  let pos = startPos;

  while (pos < endPos && shift <= SIXTY_THREE) {
    const byte = buf[pos++];
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result, nextPos: pos };
    }
    shift += SEVEN;
  }
  return null;
}

function parseProtoFields(
  buf: Uint8Array,
  start = 0,
  end = buf.length
): ProtoField[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const fields: ProtoField[] = [];
  let pos = start;

  while (pos < end) {
    const tagRes = readVarintBigInt(buf, pos, end);
    if (!tagRes) break;
    pos = tagRes.nextPos;

    const tag = Number(tagRes.value & MASK_UINT32);
    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x07;
    if (fieldNumber === 0) break;

    if (wireType === 0) {
      const valRes = readVarintBigInt(buf, pos, end);
      if (!valRes) break;
      pos = valRes.nextPos;
      fields.push({ fieldNumber, wireType, varint: valRes.value });
    } else if (wireType === 1) {
      if (pos + 8 > end) break;
      fields.push({ fieldNumber, wireType });
      pos += 8;
    } else if (wireType === 2) {
      const lenRes = readVarintBigInt(buf, pos, end);
      if (!lenRes) break;
      const len = Number(lenRes.value);
      pos = lenRes.nextPos;
      if (len < 0 || pos + len > end) break;
      fields.push({
        fieldNumber,
        wireType,
        bytes: buf.subarray(pos, pos + len),
      });
      pos += len;
    } else if (wireType === 5) {
      if (pos + 4 > end) break;
      const float32 = view.getFloat32(pos, true);
      fields.push({ fieldNumber, wireType, float32 });
      pos += 4;
    } else {
      break;
    }
  }

  return fields;
}

function decodeUtf8(bytes: Uint8Array | undefined): string {
  if (!bytes || bytes.length === 0) return "";
  return utf8Decoder.decode(bytes).trim();
}

function extractLineId(routeId: string, tripId: string): string {
  if (routeId) {
    const m = routeId.match(/ln:([^:]+)/i);
    if (m?.[1]) return m[1].trim().toUpperCase();
  }
  if (tripId) {
    const m = tripId.match(/:(\d{4}):/);
    if (m?.[1]) return m[1].toUpperCase();
  }
  return routeId.trim().toUpperCase();
}

function extractFleetId(rawVehicleId: string, label: string, entityId: string): string {
  const candidate = rawVehicleId || label || entityId;
  return candidate.replace(/^\[[^\]]+\]\s*/, "").trim();
}

/**
 * Zero-dependency decoder for TML GO Hub UNIR GTFS-RT VehiclePositions protobuf.
 * Uses BigInt for varint decoding so 64-bit Unix timestamps never overflow 32-bit JS shifts.
 */
export function parseUnirGtfsRt(
  data: Uint8Array,
  nowMs = Date.now()
): RawLiveBusVehicle[] {
  if (!(data instanceof Uint8Array) || data.length === 0) return [];

  const nowSec = nowMs / 1000;
  const deduped = new Map<string, { ts: number; vehicle: RawLiveBusVehicle }>();
  const feedFields = parseProtoFields(data);

  for (const top of feedFields) {
    if (top.fieldNumber !== 2 || !top.bytes) continue;

    let entityId = "";
    let vehicleBytes: Uint8Array | undefined;
    for (const ef of parseProtoFields(top.bytes)) {
      if (ef.fieldNumber === 1 && ef.bytes) entityId = decodeUtf8(ef.bytes);
      else if (ef.fieldNumber === 4 && ef.bytes) vehicleBytes = ef.bytes;
    }
    if (!vehicleBytes) continue;

    let tripBytes: Uint8Array | undefined;
    let posBytes: Uint8Array | undefined;
    let descBytes: Uint8Array | undefined;
    let timestamp = 0;

    for (const vf of parseProtoFields(vehicleBytes)) {
      if (vf.fieldNumber === 1 && vf.bytes) tripBytes = vf.bytes;
      else if (vf.fieldNumber === 2 && vf.bytes) posBytes = vf.bytes;
      else if (vf.fieldNumber === 5 && vf.varint !== undefined) {
        timestamp = Number(vf.varint);
      } else if (vf.fieldNumber === 8 && vf.bytes) descBytes = vf.bytes;
    }

    if (!posBytes) continue;
    if (timestamp > 0 && nowSec - timestamp > MAX_AGE_SEC) continue;

    let lat = NaN;
    let lng = NaN;
    let bearing = 0;
    let rawSpeedKmh = 0;

    for (const pf of parseProtoFields(posBytes)) {
      if (pf.fieldNumber === 1 && pf.float32 !== undefined) lat = pf.float32;
      else if (pf.fieldNumber === 2 && pf.float32 !== undefined) lng = pf.float32;
      else if (pf.fieldNumber === 3 && pf.float32 !== undefined) bearing = pf.float32;
      else if (pf.fieldNumber === 5 && pf.float32 !== undefined) rawSpeedKmh = pf.float32;
    }

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < AMP_MIN_LAT ||
      lat > AMP_MAX_LAT ||
      lng < AMP_MIN_LNG ||
      lng > AMP_MAX_LNG
    ) {
      continue;
    }

    let tripId = "";
    let routeId = "";
    let directionId = 0;
    if (tripBytes) {
      for (const tf of parseProtoFields(tripBytes)) {
        if (tf.fieldNumber === 1 && tf.bytes) tripId = decodeUtf8(tf.bytes);
        else if (tf.fieldNumber === 5 && tf.bytes) routeId = decodeUtf8(tf.bytes);
        else if (tf.fieldNumber === 6 && tf.varint !== undefined) {
          directionId = Number(tf.varint);
        }
      }
    }

    const lineId = extractLineId(routeId, tripId);
    if (!lineId) continue;

    let rawVehicleId = "";
    let vehicleLabel = "";
    if (descBytes) {
      for (const df of parseProtoFields(descBytes)) {
        if (df.fieldNumber === 1 && df.bytes) rawVehicleId = decodeUtf8(df.bytes);
        else if (df.fieldNumber === 2 && df.bytes) vehicleLabel = decodeUtf8(df.bytes);
      }
    }

    const idBase = rawVehicleId || entityId || `${lineId}_${tripId}`;
    if (!idBase) continue;
    const id = `unir_${idBase}`;

    // TML GO Hub reports Position.speed in km/h (observed 4..89 km/h)
    const speedMs =
      Number.isFinite(rawSpeedKmh) && rawSpeedKmh > 0
        ? Math.min(rawSpeedKmh / 3.6, MAX_SPEED_MS)
        : 0;
    const normalizedBearing = Number.isFinite(bearing)
      ? ((bearing % 360) + 360) % 360
      : 0;

    const vehicle: RawLiveBusVehicle = {
      id,
      fleetId: extractFleetId(rawVehicleId, vehicleLabel, entityId),
      lineId,
      direction: directionId === 1 ? 1 : 0,
      lat,
      lng,
      bearing: normalizedBearing,
      speedMs,
      observedAt:
        timestamp > 0 ? new Date(timestamp * 1000).toISOString() : undefined,
    };

    const existing = deduped.get(id);
    if (!existing || timestamp >= existing.ts) {
      deduped.set(id, { ts: timestamp, vehicle });
    }
  }

  return [...deduped.values()].map((entry) => entry.vehicle);
}
