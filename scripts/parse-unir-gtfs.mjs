#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const GTFS_DIR = path.join(ROOT_DIR, "gtfs-input", "unir");
const OUT_FILE = path.join(ROOT_DIR, "src", "data", "unir-lines.json");

const REQUIRED_FILES = [
  "routes.txt",
  "stops.txt",
  "trips.txt",
  "stop_times.txt",
];

const UNIR_LOT_META = {
  lote1: {
    label: "Lote 1 — Matosinhos · Maia · Trofa",
    color: "#009B77",
    textColor: "#FFFFFF",
    defaultHeadwayMin: 25,
  },
  lote2: {
    label: "Lote 2 — Santo Tirso · Valongo · Gondomar · Paredes",
    color: "#0284C7",
    textColor: "#FFFFFF",
    defaultHeadwayMin: 30,
  },
  lote3: {
    label: "Lote 3 — Póvoa de Varzim · Vila do Conde",
    color: "#2563EB",
    textColor: "#FFFFFF",
    defaultHeadwayMin: 30,
  },
  lote4: {
    label: "Lote 4 — Vila Nova de Gaia · Espinho",
    color: "#D97706",
    textColor: "#FFFFFF",
    defaultHeadwayMin: 25,
  },
  lote5: {
    label: "Lote 5 — Feira · S.J. Madeira · O. Azeméis · V. Cambra · Arouca",
    color: "#7C3AED",
    textColor: "#FFFFFF",
    defaultHeadwayMin: 35,
  },
};

/**
 * Classifies a UNIR route into one of the 5 official AMP lots.
 * Priority:
 *  1) Explicit lot / operator hints in agency or route_id
 *  2) Official AMP 4-digit numbering ranges
 *  3) Geographic centroid fallback
 */
export function classifyUnirLot({
  shortName = "",
  routeId = "",
  agencyId = "",
  agencyName = "",
  avgLat = NaN,
  avgLng = NaN,
}) {
  const hint = `${agencyId} ${agencyName} ${routeId}`.toUpperCase();

  if (/(?:^|[^A-Z0-9])(L1|UT1|LOTE[_ -]?1|VIANORBUS)(?:$|[^A-Z0-9])/.test(hint)) return "lote1";
  if (/(?:^|[^A-Z0-9])(L2|UT2|LOTE[_ -]?2|NEX|ALSA|GONDOMARENSE|VALPI)(?:$|[^A-Z0-9])/.test(hint)) return "lote2";
  if (/(?:^|[^A-Z0-9])(L3|UT3|LOTE[_ -]?3|LITORAL[_ -]?NORTE)(?:$|[^A-Z0-9])/.test(hint)) return "lote3";
  if (/(?:^|[^A-Z0-9])(L4|UT4|LOTE[_ -]?4|UTC|ESPINHO)(?:$|[^A-Z0-9])/.test(hint)) return "lote4";
  if (/(?:^|[^A-Z0-9])(L5|UT5|LOTE[_ -]?5|FEIRENSE|CAIMA|TRANSDEV[_ -]?L5)(?:$|[^A-Z0-9])/.test(hint)) return "lote5";

  const numMatch = String(shortName).trim().match(/^(\d{4})/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (n >= 5000 && n <= 6599) return "lote1";
    if (n >= 6600 && n <= 8999) return "lote2";
    if (n >= 3000 && n <= 4999) return "lote3";
    if (n >= 9000 && n <= 9999) return "lote4";
    if (n >= 1000 && n <= 2999) return "lote5";
  }

  if (!Number.isNaN(avgLat) && !Number.isNaN(avgLng)) {
    if (avgLat < 40.99) return "lote5";
    if (avgLat < 41.145) return "lote4";
    if (avgLat >= 41.28 && avgLng < -8.62) return "lote3";
    if (avgLng > -8.56) return "lote2";
    return "lote1";
  }

  return "lote1";
}

function exitWithHelp(missingFiles) {
  console.error("\n❌ Ficheiros GTFS da UNIR em falta em /gtfs-input/unir/:\n");
  for (const f of missingFiles) {
    console.error(`   - gtfs-input/unir/${f}`);
  }
  console.error(`
Como importar o GTFS oficial da UNIR (AMP / Transportes Metropolitanos do Porto):
  1. Obtém o ficheiro ZIP GTFS oficial da rede UNIR (dados.gov.pt / AMP).
  2. Extrai os ficheiros .txt (routes.txt, stops.txt, shapes.txt, trips.txt, stop_times.txt) para:
     ${GTFS_DIR}
  3. Corre:
     node scripts/parse-unir-gtfs.mjs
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

function roundCoord5(n) {
  return Math.round(n * 1e5) / 1e5;
}

function roundStopCoord(n) {
  return Math.round(n * 1e6) / 1e6;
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

function parseGtfsTimeSec(timeStr) {
  if (!timeStr) return null;
  const parts = timeStr.split(":").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function estimateHeadwayMin(departuresSec, fallbackMin) {
  if (!departuresSec || departuresSec.length < 3) return fallbackMin;
  const sorted = [...departuresSec].sort((a, b) => a - b);
  const gaps = [];
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1];
    if (gap >= 120 && gap <= 7200) gaps.push(gap);
  }
  if (gaps.length === 0) return fallbackMin;
  gaps.sort((a, b) => a - b);
  const medianSec = gaps[Math.floor(gaps.length / 2)];
  return Math.max(5, Math.min(90, Math.round(medianSec / 60)));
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

  console.log("📥 A ler GTFS oficial da UNIR em:", GTFS_DIR);

  // 0. Optional agency.txt
  const agencyNameMap = new Map();
  if (fs.existsSync(path.join(GTFS_DIR, "agency.txt"))) {
    await streamCsv("agency.txt", (a) => {
      if (a.agency_id) agencyNameMap.set(a.agency_id, a.agency_name || "");
    });
  }

  // 0b. Optional calendar.txt to identify weekday services
  const weekdayServices = new Set();
  const hasCalendar = fs.existsSync(path.join(GTFS_DIR, "calendar.txt"));
  if (hasCalendar) {
    await streamCsv("calendar.txt", (c) => {
      if (
        c.service_id &&
        (c.monday === "1" ||
          c.tuesday === "1" ||
          c.wednesday === "1" ||
          c.thursday === "1" ||
          c.friday === "1")
      ) {
        weekdayServices.add(c.service_id);
      }
    });
  }

  // 1. Routes
  const routeMap = new Map();
  await streamCsv("routes.txt", (r) => {
    const shortName = (r.route_short_name || "").trim().toUpperCase();
    if (!r.route_id || !shortName) return;
    const agencyName = r.agency_id ? agencyNameMap.get(r.agency_id) || "" : "";
    routeMap.set(r.route_id, {
      routeId: r.route_id,
      id: shortName,
      longName: (r.route_long_name || "").trim(),
      agencyId: r.agency_id || "",
      agencyName,
    });
  });

  // 2. Stops — preserve exact stop_code, stop_id, stop_lat, stop_lon (never group by name)
  const stopMap = new Map();
  await streamCsv("stops.txt", (s) => {
    const lat = Number(s.stop_lat);
    const lng = Number(s.stop_lon);
    if (!s.stop_id || Number.isNaN(lat) || Number.isNaN(lng)) return;
    stopMap.set(s.stop_id, {
      id: `unir_${s.stop_id}`,
      code: (s.stop_code || s.stop_id).trim().toUpperCase(),
      name: (s.stop_name || s.stop_id).trim(),
      lat: roundStopCoord(lat),
      lng: roundStopCoord(lng),
    });
  });

  // 3. Trips — pick canonical (most frequent) shape_id per (lineId, direction_id), preferring base routes (:0)
  const shapeCountsByLineDir = new Map();
  const baseShapesByLineDir = new Map();
  const allTrips = [];
  await streamCsv("trips.txt", (t) => {
    const route = routeMap.get(t.route_id);
    if (!route || !t.trip_id) return;
    const dir = Number(t.direction_id) === 1 ? 1 : 0;
    const shapeId = (t.shape_id || "").trim();
    const key = `${route.id}|${dir}`;
    let counts = shapeCountsByLineDir.get(key);
    if (!counts) {
      counts = new Map();
      shapeCountsByLineDir.set(key, counts);
    }
    counts.set(shapeId, (counts.get(shapeId) ?? 0) + 1);
    if (shapeId && route.routeId.endsWith(":0")) {
      let baseSet = baseShapesByLineDir.get(key);
      if (!baseSet) {
        baseSet = new Set();
        baseShapesByLineDir.set(key, baseSet);
      }
      baseSet.add(shapeId);
    }
    const isWeekday =
      !hasCalendar || weekdayServices.size === 0 || weekdayServices.has(t.service_id);
    allTrips.push({
      tripId: t.trip_id,
      key,
      lineId: route.id,
      routeId: route.routeId,
      agencyId: route.agencyId,
      agencyName: route.agencyName,
      longName: route.longName,
      direction: dir,
      shapeId,
      isWeekday,
    });
  });

  const canonicalShapeByLineDir = new Map();
  for (const [key, counts] of shapeCountsByLineDir.entries()) {
    const baseSet = baseShapesByLineDir.get(key);
    let bestShapeId = null;
    let bestCount = -1;
    let bestHasShape = false;
    let bestIsBase = false;
    for (const [shapeId, count] of counts.entries()) {
      const hasShape = shapeId.length > 0;
      const isBase = Boolean(baseSet && baseSet.has(shapeId));
      if (
        (hasShape && !bestHasShape) ||
        (hasShape === bestHasShape && isBase && !bestIsBase) ||
        (hasShape === bestHasShape && isBase === bestIsBase && count > bestCount)
      ) {
        bestShapeId = shapeId;
        bestCount = count;
        bestHasShape = hasShape;
        bestIsBase = isBase;
      }
    }
    if (bestShapeId !== null) {
      canonicalShapeByLineDir.set(key, bestShapeId);
    }
  }

  const candidateTrips = new Map();
  const usedShapeIds = new Set();
  for (const tr of allTrips) {
    if (canonicalShapeByLineDir.get(tr.key) !== tr.shapeId) continue;
    candidateTrips.set(tr.tripId, tr);
    if (tr.shapeId) usedShapeIds.add(tr.shapeId);
  }

  // 4a. Pass 1 over stop_times.txt: count valid stops per candidate trip & collect earliest departure per weekday trip
  const stopCountByTrip = new Map();
  const firstDepByTrip = new Map();
  await streamCsv("stop_times.txt", (st) => {
    const meta = candidateTrips.get(st.trip_id);
    if (!meta) return;
    const seq = Number(st.stop_sequence);
    if (Number.isNaN(seq) || !stopMap.has(st.stop_id)) return;
    stopCountByTrip.set(st.trip_id, (stopCountByTrip.get(st.trip_id) ?? 0) + 1);

    if (meta.isWeekday) {
      const depSec = parseGtfsTimeSec(st.departure_time || st.arrival_time);
      if (depSec !== null) {
        const prev = firstDepByTrip.get(st.trip_id);
        if (!prev || seq < prev.seq) {
          firstDepByTrip.set(st.trip_id, { seq, depSec: depSec % 86400 });
        }
      }
    }
  });

  const bestTripIdByLineDir = new Map();
  const bestTripCountByLineDir = new Map();
  const departuresByLineDir = new Map();

  for (const [tripId, count] of stopCountByTrip.entries()) {
    if (count < 2) continue;
    const meta = candidateTrips.get(tripId);
    const prevCount = bestTripCountByLineDir.get(meta.key) ?? -1;
    if (count > prevCount) {
      bestTripIdByLineDir.set(meta.key, tripId);
      bestTripCountByLineDir.set(meta.key, count);
    }
    const firstDep = firstDepByTrip.get(tripId);
    if (firstDep) {
      let set = departuresByLineDir.get(meta.key);
      if (!set) {
        set = new Set();
        departuresByLineDir.set(meta.key, set);
      }
      set.add(firstDep.depSec);
    }
  }

  const selectedTripIds = new Set(bestTripIdByLineDir.values());

  // 4b. Pass 2 over stop_times.txt: collect exact ordered stops for representative trips only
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
    entries.sort((a, b) => a.seq - b.seq);
    bestTripByLineDir.set(key, {
      meta,
      stops: entries.map((e) => stopMap.get(e.stopId)).filter(Boolean),
    });
  }

  // 5. Stream shapes.txt only for selected canonical shape_ids, simplify DP 8m & round to 5 decimals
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
      list.push({ seq, lng, lat });
    });
  }

  const shapeMap = new Map();
  for (const [shapeId, pts] of shapePts.entries()) {
    pts.sort((a, b) => a.seq - b.seq);
    const rounded = dedupeConsecutiveCoords(
      pts.map((p) => [roundCoord5(p.lng), roundCoord5(p.lat)])
    );
    const simplified = simplifyPolylineDP(rounded, 8.0);
    shapeMap.set(shapeId, simplified);
  }

  // 6. Emit compact v2 JSON dataset with deduplicated stops
  const uniqueLineIds = new Set();
  for (const key of bestTripByLineDir.keys()) {
    uniqueLineIds.add(key.split("|")[0]);
  }
  const sortedLineIds = [...uniqueLineIds].sort((a, b) =>
    a.localeCompare(b, "pt", { numeric: true })
  );

  const usedStops = new Map();
  const compactLines = [];

  for (const lineId of sortedLineIds) {
    const outTrip =
      bestTripByLineDir.get(`${lineId}|0`) ||
      bestTripByLineDir.get(`${lineId}|1`);
    if (!outTrip || outTrip.stops.length < 2) continue;

    const inTrip =
      outTrip.meta.direction === 0
        ? bestTripByLineDir.get(`${lineId}|1`)
        : undefined;

    for (const s of outTrip.stops) usedStops.set(s.id, s);
    if (inTrip) {
      for (const s of inTrip.stops) usedStops.set(s.id, s);
    }

    let sumLat = 0;
    let sumLng = 0;
    for (const s of outTrip.stops) {
      sumLat += s.lat;
      sumLng += s.lng;
    }
    const avgLat = sumLat / outTrip.stops.length;
    const avgLng = sumLng / outTrip.stops.length;

    const groupId = classifyUnirLot({
      shortName: lineId,
      routeId: outTrip.meta.routeId,
      agencyId: outTrip.meta.agencyId,
      agencyName: outTrip.meta.agencyName,
      avgLat,
      avgLng,
    });
    const lotMeta = UNIR_LOT_META[groupId];

    const outKey = `${lineId}|${outTrip.meta.direction}`;
    const departuresOutSec = departuresByLineDir.has(outKey)
      ? [...departuresByLineDir.get(outKey)].sort((a, b) => a - b)
      : undefined;
    const departuresInSec =
      inTrip && departuresByLineDir.has(`${lineId}|1`)
        ? [...departuresByLineDir.get(`${lineId}|1`)].sort((a, b) => a - b)
        : undefined;

    const allDeps = [
      ...(departuresOutSec ?? []),
      ...(departuresInSec ?? []),
    ];
    const minDep = allDeps.length > 0 ? Math.min(...allDeps) : 6 * 3600;
    const maxDep = allDeps.length > 0 ? Math.max(...allDeps) : 23 * 3600 + 30 * 60;
    const serviceWindowSec = [
      Math.max(0, minDep - 300),
      Math.min(86400, maxDep + 3600),
    ];

    const shape =
      (outTrip.meta.shapeId && shapeMap.get(outTrip.meta.shapeId)) ||
      outTrip.stops.map((s) => [roundCoord5(s.lng), roundCoord5(s.lat)]);

    const shapeInbound =
      inTrip && inTrip.stops.length >= 2
        ? (inTrip.meta.shapeId && shapeMap.get(inTrip.meta.shapeId)) ||
          inTrip.stops.map((s) => [roundCoord5(s.lng), roundCoord5(s.lat)])
        : undefined;

    const entry = {
      id: lineId,
      groupId,
      name:
        outTrip.meta.longName ||
        `${outTrip.stops[0].name} – ${outTrip.stops[outTrip.stops.length - 1].name}`,
      color: lotMeta.color,
      textColor: lotMeta.textColor,
      terminals: [
        outTrip.stops[0].name,
        outTrip.stops[outTrip.stops.length - 1].name,
      ],
      headwayMin: estimateHeadwayMin(departuresOutSec, lotMeta.defaultHeadwayMin),
      stopIds: outTrip.stops.map((s) => s.id),
      shape,
      serviceWindowSec,
    };

    if (inTrip && inTrip.stops.length >= 2) {
      entry.stopIdsInbound = inTrip.stops.map((s) => s.id);
    }
    if (shapeInbound && shapeInbound.length >= 2) {
      entry.shapeInbound = shapeInbound;
    }
    if (departuresOutSec && departuresOutSec.length > 0) {
      entry.departuresOutSec = departuresOutSec;
    }
    if (departuresInSec && departuresInSec.length > 0) {
      entry.departuresInSec = departuresInSec;
    }

    compactLines.push(entry);
  }

  const dataset = {
    version: 2,
    stops: [...usedStops.values()],
    lines: compactLines,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(dataset) + "\n", "utf8");
  const sizeKb = Math.round(fs.statSync(OUT_FILE).size / 1024);

  const perLot = { lote1: 0, lote2: 0, lote3: 0, lote4: 0, lote5: 0 };
  for (const l of compactLines) perLot[l.groupId] += 1;

  console.log(
    `✅ UNIR GTFS oficial convertido! ${compactLines.length} linhas e ${dataset.stops.length} paragens gravadas em ${OUT_FILE} (${sizeKb} KB)`
  );
  console.log("   - Por lote:", perLot);
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error("❌ Erro ao converter GTFS da UNIR:", err);
    process.exit(1);
  });
}
