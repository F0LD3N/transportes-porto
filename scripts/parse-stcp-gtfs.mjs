#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const GTFS_DIR = path.join(ROOT_DIR, "gtfs-input", "stcp");
const OUT_FILE = path.join(ROOT_DIR, "src", "data", "stcp-lines.json");

const REQUIRED_FILES = [
  "routes.txt",
  "stops.txt",
  "trips.txt",
  "stop_times.txt",
];

const GROUPS = {
  porto: {
    color: "#0072CE",
    textColor: "#FFFFFF",
    headwayMin: 12,
    serviceWindowSec: [19800, 90000],
    lines: new Set([
      "200", "201", "202", "203", "204", "205", "206", "207", "208", "209",
      "300", "301", "302", "303", "304", "305",
      "400", "401", "402", "403", "404", "ZC",
    ]),
  },
  matosinhos: {
    color: "#F59E0B",
    textColor: "#18181B",
    headwayMin: 13,
    serviceWindowSec: [19800, 90000],
    lines: new Set(["500", "501", "502", "503", "504", "505", "506", "507", "508"]),
  },
  maia: {
    color: "#16A34A",
    textColor: "#FFFFFF",
    headwayMin: 14,
    serviceWindowSec: [19800, 90000],
    lines: new Set(["600", "601", "602", "603", "604", "605"]),
  },
  valongo: {
    color: "#DC2626",
    textColor: "#FFFFFF",
    headwayMin: 14,
    serviceWindowSec: [19800, 90000],
    lines: new Set(["700", "701", "702", "703", "704", "705", "706", "707"]),
  },
  gondomar: {
    color: "#9333EA",
    textColor: "#FFFFFF",
    headwayMin: 14,
    serviceWindowSec: [19800, 90000],
    lines: new Set(["800", "801", "803", "804", "805", "806"]),
  },
  gaia: {
    color: "#F97316",
    textColor: "#FFFFFF",
    headwayMin: 13,
    serviceWindowSec: [19800, 90000],
    lines: new Set(["900", "901", "902", "903", "904", "905", "906", "907"]),
  },
  madrugada: {
    color: "#1E293B",
    textColor: "#FFFFFF",
    headwayMin: 18,
    serviceWindowSec: [1800, 20700],
    lines: new Set([
      "1M", "2M", "3M", "4M", "5M", "7M",
      "8M", "9M", "10M", "11M", "12M", "13M",
    ]),
  },
};

function classifyGroup(lineId) {
  for (const [groupId, meta] of Object.entries(GROUPS)) {
    if (meta.lines.has(lineId)) {
      return { groupId, ...meta };
    }
  }
  return null;
}

function exitWithHelp(missingFiles) {
  console.error("\n❌ Ficheiros GTFS da STCP em falta em /gtfs-input/stcp/:\n");
  for (const f of missingFiles) {
    console.error(`   - gtfs-input/stcp/${f}`);
  }
  console.error(`
Como importar o GTFS oficial da STCP:
  1. Descarrega o ficheiro ZIP GTFS da STCP em Porto Open Data (dadosabertos.cm-porto.pt).
  2. Extrai os ficheiros .txt (routes.txt, stops.txt, shapes.txt, trips.txt, stop_times.txt) para:
     ${GTFS_DIR}
  3. Corre:
     node scripts/parse-stcp-gtfs.mjs
`);
  process.exit(1);
}

function parseCsvLine(line) {
  const fields = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(field.trim());
      field = "";
    } else {
      field += ch;
    }
  }
  fields.push(field.trim());
  return fields;
}

async function streamCsv(filename, onRow) {
  const fullPath = path.join(GTFS_DIR, filename);
  const rl = readline.createInterface({
    input: fs.createReadStream(fullPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  let headers = null;
  for await (let line of rl) {
    if (!headers) {
      if (line.charCodeAt(0) === 0xfeff) line = line.slice(1);
      headers = parseCsvLine(line);
      continue;
    }
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    const row = {};
    for (let i = 0; i < headers.length; i++) {
      row[headers[i]] = cols[i] ?? "";
    }
    onRow(row);
  }
}

function roundCoord(n) {
  return Math.round(n * 1e6) / 1e6;
}

function roundCoord5(n) {
  return Math.round(n * 1e5) / 1e5;
}

function simplifyPolylineDP(coords, toleranceM) {
  if (coords.length <= 2 || toleranceM <= 0) return coords;
  const midLat = coords[Math.floor(coords.length / 2)][1];
  const cosLat = Math.cos((midLat * Math.PI) / 180);
  const mx = 111_320 * cosLat;
  const my = 111_320;

  const perpDist = (p, a, b) => {
    const px = (p[0] - a[0]) * mx;
    const py = (p[1] - a[1]) * my;
    const bx = (b[0] - a[0]) * mx;
    const by = (b[1] - a[1]) * my;
    const lenSq = bx * bx + by * by;
    if (lenSq <= 1e-6) return Math.hypot(px, py);
    const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
    return Math.hypot(px - bx * t, py - by * t);
  };

  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;
  const stack = [[0, coords.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    let maxDist = -1;
    let maxIdx = -1;
    const a = coords[start];
    const b = coords[end];
    for (let i = start + 1; i < end; i++) {
      const d = perpDist(coords[i], a, b);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > toleranceM && maxIdx > start) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < coords.length; i++) {
    if (keep[i]) out.push(coords[i]);
  }
  return out;
}

function dedupeConsecutiveCoords(coords) {
  if (coords.length <= 1) return coords;
  const out = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const prev = out[out.length - 1];
    const curr = coords[i];
    if (curr[0] !== prev[0] || curr[1] !== prev[1]) {
      out.push(curr);
    }
  }
  return out;
}

async function main() {
  if (!fs.existsSync(GTFS_DIR)) {
    exitWithHelp([...REQUIRED_FILES, "shapes.txt (recomendado)"]);
  }
  const missing = REQUIRED_FILES.filter(
    (f) => !fs.existsSync(path.join(GTFS_DIR, f))
  );
  if (missing.length > 0) {
    exitWithHelp(missing);
  }

  console.log("📥 A ler GTFS oficial da STCP em:", GTFS_DIR);

  // 1. Routes
  const routeIdToLine = new Map();
  const lineLongNames = new Map();
  await streamCsv("routes.txt", (r) => {
    const shortName = (r.route_short_name || "").trim().toUpperCase();
    const cls = classifyGroup(shortName);
    if (!cls) return;
    routeIdToLine.set(r.route_id, { id: shortName, ...cls });
    if (r.route_long_name) {
      lineLongNames.set(shortName, r.route_long_name.trim());
    }
  });

  // 2. Stops (preserving exact street stop_code, stop_name, stop_lat, stop_lon)
  const stopMap = new Map();
  await streamCsv("stops.txt", (s) => {
    const lat = Number(s.stop_lat);
    const lng = Number(s.stop_lon);
    if (!s.stop_id || Number.isNaN(lat) || Number.isNaN(lng)) return;
    stopMap.set(s.stop_id, {
      id: `stcp_${s.stop_id}`,
      code: (s.stop_code || s.stop_id).trim().toUpperCase(),
      name: s.stop_name || s.stop_id,
      lat: roundCoord(lat),
      lng: roundCoord(lng),
    });
  });

  // 3. Trips — scan ALL trips to find the most frequent canonical shape_id per (lineId, direction)
  const shapeCountsByLineDir = new Map(); // `${lineId}|${dir}` -> Map<shapeId, count>
  const allTrips = [];
  await streamCsv("trips.txt", (t) => {
    const info = routeIdToLine.get(t.route_id);
    if (!info || !t.trip_id) return;
    const dir = Number(t.direction_id) === 1 ? 1 : 0;
    const shapeId = (t.shape_id || "").trim();
    const key = `${info.id}|${dir}`;
    let counts = shapeCountsByLineDir.get(key);
    if (!counts) {
      counts = new Map();
      shapeCountsByLineDir.set(key, counts);
    }
    counts.set(shapeId, (counts.get(shapeId) ?? 0) + 1);
    allTrips.push({ tripId: t.trip_id, key, lineId: info.id, direction: dir, shapeId });
  });

  // Select canonical (most frequent) shape_id per (lineId, direction), preferring non-empty shape_id
  const canonicalShapeByLineDir = new Map();
  for (const [key, counts] of shapeCountsByLineDir.entries()) {
    let bestShapeId = null;
    let bestCount = -1;
    let bestHasShape = false;
    for (const [shapeId, count] of counts.entries()) {
      const hasShape = shapeId.length > 0;
      if (
        (hasShape && !bestHasShape) ||
        (hasShape === bestHasShape && count > bestCount)
      ) {
        bestShapeId = shapeId;
        bestCount = count;
        bestHasShape = hasShape;
      }
    }
    if (bestShapeId !== null) {
      canonicalShapeByLineDir.set(key, bestShapeId);
    }
  }

  const candidateTrips = new Map(); // tripId -> { key, lineId, direction, shapeId }
  const usedShapeIds = new Set();
  for (const tr of allTrips) {
    if (canonicalShapeByLineDir.get(tr.key) !== tr.shapeId) continue;
    candidateTrips.set(tr.tripId, tr);
    if (tr.shapeId) usedShapeIds.add(tr.shapeId);
  }

  // 4a. Pass 1 over stop_times.txt: count valid stops per candidate trip (low RAM)
  const stopCountByTrip = new Map();
  await streamCsv("stop_times.txt", (st) => {
    if (!candidateTrips.has(st.trip_id)) return;
    const seq = Number(st.stop_sequence);
    if (Number.isNaN(seq) || !stopMap.has(st.stop_id)) return;
    stopCountByTrip.set(st.trip_id, (stopCountByTrip.get(st.trip_id) ?? 0) + 1);
  });

  // Pick representative trip with the most stops for each canonical (lineId, direction, shapeId)
  const bestTripIdByLineDir = new Map();
  const bestTripCountByLineDir = new Map();
  for (const [tripId, count] of stopCountByTrip.entries()) {
    if (count < 2) continue;
    const meta = candidateTrips.get(tripId);
    const prevCount = bestTripCountByLineDir.get(meta.key) ?? -1;
    if (count > prevCount) {
      bestTripIdByLineDir.set(meta.key, tripId);
      bestTripCountByLineDir.set(meta.key, count);
    }
  }

  const selectedTripIds = new Set(bestTripIdByLineDir.values());

  // 4b. Pass 2 over stop_times.txt: collect exact ordered stops only for selected representative trips
  const stopsByTrip = new Map();
  await streamCsv("stop_times.txt", (st) => {
    if (!selectedTripIds.has(st.trip_id)) return;
    const seq = Number(st.stop_sequence);
    if (Number.isNaN(seq) || !stopMap.has(st.stop_id)) return;
    let list = stopsByTrip.get(st.trip_id);
    if (!list) {
      list = [];
      stopsByTrip.set(st.trip_id, list);
    }
    list.push({ seq, stopId: st.stop_id });
  });

  const bestTripByLineDir = new Map();
  for (const [key, tripId] of bestTripIdByLineDir.entries()) {
    const meta = candidateTrips.get(tripId);
    const entries = stopsByTrip.get(tripId) ?? [];
    if (entries.length < 2) continue;
    bestTripByLineDir.set(key, {
      direction: meta.direction,
      shapeId: meta.shapeId,
      entries,
    });
  }

  // 5. Stream shapes.txt only for selected canonical shape_ids (full street geometry, no decimation)
  const shapePts = new Map();
  const shapesPath = path.join(GTFS_DIR, "shapes.txt");
  if (fs.existsSync(shapesPath) && usedShapeIds.size > 0) {
    await streamCsv("shapes.txt", (sp) => {
      if (!usedShapeIds.has(sp.shape_id)) return;
      const lat = Number(sp.shape_pt_lat);
      const lng = Number(sp.shape_pt_lon);
      const seq = Number(sp.shape_pt_sequence);
      if (Number.isNaN(lat) || Number.isNaN(lng) || Number.isNaN(seq)) return;
      let list = shapePts.get(sp.shape_id);
      if (!list) {
        list = [];
        shapePts.set(sp.shape_id, list);
      }
      list.push({ seq, lng: roundCoord(lng), lat: roundCoord(lat) });
    });
  }

  const shapeMap = new Map();
  for (const [shapeId, pts] of shapePts.entries()) {
    pts.sort((a, b) => a.seq - b.seq);
    const rounded = dedupeConsecutiveCoords(
      pts.map((p) => [roundCoord5(p.lng), roundCoord5(p.lat)])
    );
    shapeMap.set(shapeId, simplifyPolylineDP(rounded, 3.5));
  }

  const buildOrderedStops = (trip) => {
    trip.entries.sort((a, b) => a.seq - b.seq);
    return trip.entries.map((e) => stopMap.get(e.stopId)).filter(Boolean);
  };

  const usedStops = new Map();
  const outputLines = [];
  for (const [groupId, meta] of Object.entries(GROUPS)) {
    for (const lineId of meta.lines) {
      const outTrip =
        bestTripByLineDir.get(`${lineId}|0`) ||
        bestTripByLineDir.get(`${lineId}|1`);
      if (!outTrip) continue;

      const stops = buildOrderedStops(outTrip);
      if (stops.length < 2) continue;

      const inTrip =
        outTrip.direction === 0 ? bestTripByLineDir.get(`${lineId}|1`) : undefined;
      const stopsInbound = inTrip ? buildOrderedStops(inTrip) : undefined;

      for (const s of stops) usedStops.set(s.id, s);
      if (stopsInbound) {
        for (const s of stopsInbound) usedStops.set(s.id, s);
      }

      const shape =
        (outTrip.shapeId && shapeMap.get(outTrip.shapeId)) ||
        stops.map((s) => [roundCoord5(s.lng), roundCoord5(s.lat)]);

      const shapeInbound =
        stopsInbound && stopsInbound.length >= 2
          ? (inTrip.shapeId && shapeMap.get(inTrip.shapeId)) ||
            stopsInbound.map((s) => [roundCoord5(s.lng), roundCoord5(s.lat)])
          : undefined;

      const longName =
        lineLongNames.get(lineId) ||
        `${stops[0].name} – ${stops[stops.length - 1].name}`;

      const entry = {
        id: lineId,
        groupId,
        name: longName,
        color: meta.color,
        textColor: meta.textColor,
        terminals: [stops[0].name, stops[stops.length - 1].name],
        headwayMin: meta.headwayMin,
        serviceWindowSec: meta.serviceWindowSec,
        stopIds: stops.map((s) => s.id),
        shape,
      };
      if (stopsInbound && stopsInbound.length >= 2) {
        entry.stopIdsInbound = stopsInbound.map((s) => s.id);
      }
      if (shapeInbound && shapeInbound.length >= 2) {
        entry.shapeInbound = shapeInbound;
      }

      outputLines.push(entry);
    }
  }

  const dataset = {
    version: 2,
    stops: [...usedStops.values()],
    lines: outputLines,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(dataset) + "\n", "utf8");
  const sizeKb = Math.round(fs.statSync(OUT_FILE).size / 1024);
  console.log(
    `✅ STCP GTFS oficial convertido! ${outputLines.length} linhas e ${dataset.stops.length} paragens gravadas em ${OUT_FILE} (${sizeKb} KB)`
  );
}

main().catch((err) => {
  console.error("❌ Erro ao converter GTFS da STCP:", err);
  process.exit(1);
});
