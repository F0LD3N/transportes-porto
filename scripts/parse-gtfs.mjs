#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const GTFS_DIR = path.join(ROOT_DIR, "gtfs-input");
const OUT_DIR = path.join(ROOT_DIR, "src", "data");

const LINE_META = {
  A: {
    name: "Linha Azul",
    shortName: "A",
    color: "#0072CE",
    textColor: "#FFFFFF",
  },
  B: {
    name: "Linha Vermelha",
    shortName: "B",
    color: "#E30613",
    textColor: "#FFFFFF",
  },
  C: {
    name: "Linha Verde",
    shortName: "C",
    color: "#78BE20",
    textColor: "#FFFFFF",
  },
  D: {
    name: "Linha Amarela",
    shortName: "D",
    color: "#FFD100",
    textColor: "#18181B",
  },
  E: {
    name: "Linha Roxa",
    shortName: "E",
    color: "#6E2C91",
    textColor: "#FFFFFF",
  },
  F: {
    name: "Linha Laranja",
    shortName: "F",
    color: "#F37021",
    textColor: "#FFFFFF",
  },
};

const VALID_LINES = ["A", "B", "C", "D", "E", "F"];
const REQUIRED_FILES = [
  "stops.txt",
  "routes.txt",
  "trips.txt",
  "stop_times.txt",
];

function exitWithHelp(missingFiles) {
  console.error("\n❌ Ficheiros GTFS em falta na pasta /gtfs-input/:\n");
  for (const f of missingFiles) {
    console.error(`   - gtfs-input/${f}`);
  }
  console.error(`
Como obter e importar o GTFS oficial da Metro do Porto:
  1. Acede ao Portal de Dados Abertos (dados.gov.pt) ou ao site da Metro do Porto / Porto Open Data.
  2. Descarrega o ficheiro ZIP GTFS da Metro do Porto.
  3. Extrai os ficheiros .txt (stops.txt, routes.txt, shapes.txt, trips.txt, stop_times.txt) para:
     ${GTFS_DIR}
  4. Volta a correr:
     npm run parse-gtfs
`);
  process.exit(1);
}

/**
 * Robust RFC-4180 CSV parser supporting UTF-8 BOM, CRLF/LF, quoted fields and escaped quotes.
 */
function parseCsv(content) {
  if (content.charCodeAt(0) === 0xfeff) {
    content = content.slice(1);
  }
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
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
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\r") {
      if (content[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  const records = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.length === 1 && r[0].trim() === "") continue;
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = (r[j] ?? "").trim();
    }
    records.push(obj);
  }
  return records;
}

function readCsvFile(filename) {
  const fullPath = path.join(GTFS_DIR, filename);
  return parseCsv(fs.readFileSync(fullPath, "utf8"));
}

function parseGtfsTime(timeStr) {
  if (!timeStr) return null;
  const parts = timeStr.split(":").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function detectLineId(route) {
  const shortName = (route.route_short_name || "").toUpperCase().trim();
  if (VALID_LINES.includes(shortName)) return shortName;

  const matchShort = shortName.match(/\b([A-F])\b/);
  if (matchShort) return matchShort[1];

  const longName = (route.route_long_name || "").toUpperCase();
  const matchLong = longName.match(/LINHA\s+([A-F])\b/);
  if (matchLong) return matchLong[1];

  const idMatch = (route.route_id || "").toUpperCase().match(/(?:^|[_-])([A-F])(?:$|[_-])/);
  if (idMatch) return idMatch[1];

  return null;
}

function roundCoord(n) {
  return Math.round(n * 1e6) / 1e6;
}

function main() {
  if (!fs.existsSync(GTFS_DIR)) {
    exitWithHelp([...REQUIRED_FILES, "shapes.txt (opcional)"]);
  }

  const missing = REQUIRED_FILES.filter(
    (f) => !fs.existsSync(path.join(GTFS_DIR, f))
  );
  if (missing.length > 0) {
    exitWithHelp(missing);
  }

  console.log("📥 A ler ficheiros GTFS de:", GTFS_DIR);

  const stopsRaw = readCsvFile("stops.txt");
  const routesRaw = readCsvFile("routes.txt");
  const tripsRaw = readCsvFile("trips.txt");
  const stopTimesRaw = readCsvFile("stop_times.txt");

  const shapesPath = path.join(GTFS_DIR, "shapes.txt");
  const shapesRaw = fs.existsSync(shapesPath) ? readCsvFile("shapes.txt") : [];
  if (shapesRaw.length === 0) {
    console.warn(
      "⚠️  shapes.txt não encontrado ou vazio; a usar coordenadas das estações como traçado."
    );
  }

  // 1. Map stops (prefer parent_station if present to merge platforms)
  const rawStopMap = new Map();
  for (const s of stopsRaw) {
    const lat = Number(s.stop_lat);
    const lng = Number(s.stop_lon);
    if (!s.stop_id || Number.isNaN(lat) || Number.isNaN(lng)) continue;
    rawStopMap.set(s.stop_id, {
      id: s.stop_id,
      name: s.stop_name || s.stop_id,
      lat: roundCoord(lat),
      lng: roundCoord(lng),
      parentStation: s.parent_station || "",
    });
  }

  const canonicalStopId = (stopId) => {
    const s = rawStopMap.get(stopId);
    if (s && s.parentStation && rawStopMap.has(s.parentStation)) {
      return s.parentStation;
    }
    return stopId;
  };

  // 2. Map routes A-F
  const routeIdToLine = new Map();
  const routeMeta = new Map();
  for (const r of routesRaw) {
    const lineId = detectLineId(r);
    if (!lineId) continue;
    routeIdToLine.set(r.route_id, lineId);
    routeMeta.set(r.route_id, r);
  }

  if (routeIdToLine.size === 0) {
    console.error(
      "❌ Nenhuma linha A–F da Metro do Porto foi encontrada em routes.txt."
    );
    process.exit(1);
  }

  // 3. Build shape polylines
  const shapePoints = new Map();
  for (const sp of shapesRaw) {
    if (!sp.shape_id) continue;
    const lat = Number(sp.shape_pt_lat);
    const lng = Number(sp.shape_pt_lon);
    const seq = Number(sp.shape_pt_sequence);
    if (Number.isNaN(lat) || Number.isNaN(lng) || Number.isNaN(seq)) continue;
    if (!shapePoints.has(sp.shape_id)) shapePoints.set(sp.shape_id, []);
    shapePoints.get(sp.shape_id).push({ seq, lng: roundCoord(lng), lat: roundCoord(lat) });
  }
  const shapeMap = new Map();
  for (const [shapeId, pts] of shapePoints.entries()) {
    pts.sort((a, b) => a.seq - b.seq);
    shapeMap.set(
      shapeId,
      pts.map((p) => [p.lng, p.lat])
    );
  }

  // 3b. Optional calendar.txt to classify weekday / saturday / sunday services
  const calendarPath = path.join(GTFS_DIR, "calendar.txt");
  const serviceTypeMap = new Map();
  if (fs.existsSync(calendarPath)) {
    const calendarRaw = readCsvFile("calendar.txt");
    for (const c of calendarRaw) {
      if (!c.service_id) continue;
      const isWeekday =
        c.monday === "1" ||
        c.tuesday === "1" ||
        c.wednesday === "1" ||
        c.thursday === "1" ||
        c.friday === "1";
      const isSat = c.saturday === "1";
      const isSun = c.sunday === "1";
      if (isWeekday && !isSat && !isSun) serviceTypeMap.set(c.service_id, "weekday");
      else if (isSat && !isWeekday && !isSun) serviceTypeMap.set(c.service_id, "saturday");
      else if (isSun && !isWeekday && !isSat) serviceTypeMap.set(c.service_id, "sunday");
      else serviceTypeMap.set(c.service_id, "all");
    }
  }

  // 4. Filter trips for lines A-F
  const tripMap = new Map();
  for (const t of tripsRaw) {
    const lineId = routeIdToLine.get(t.route_id);
    if (!lineId) continue;
    const dir = Number(t.direction_id) === 1 ? 1 : 0;
    const serviceType = (t.service_id && serviceTypeMap.get(t.service_id)) || "all";
    tripMap.set(t.trip_id, {
      tripId: t.trip_id,
      routeId: t.route_id,
      lineId,
      direction: dir,
      headsign: t.trip_headsign || "",
      shapeId: t.shape_id || "",
      serviceType,
    });
  }

  // 5. Group stop_times by trip_id
  const stopTimesByTrip = new Map();
  for (const st of stopTimesRaw) {
    if (!tripMap.has(st.trip_id)) continue;
    const seq = Number(st.stop_sequence);
    const arr = parseGtfsTime(st.arrival_time);
    const dep = parseGtfsTime(st.departure_time);
    if (Number.isNaN(seq) || arr === null || dep === null) continue;
    const stopId = canonicalStopId(st.stop_id);
    if (!rawStopMap.has(stopId)) continue;
    if (!stopTimesByTrip.has(st.trip_id)) stopTimesByTrip.set(st.trip_id, []);
    stopTimesByTrip.get(st.trip_id).push({
      seq,
      stopId,
      arr,
      dep: Math.max(dep, arr),
    });
  }

  // 6. Group trips into RoutePatterns
  const patternBuckets = new Map();
  const stationLines = new Map();
  const lineShapeCandidates = new Map();
  const lineStationSequences = new Map();

  for (const [tripId, entries] of stopTimesByTrip.entries()) {
    if (entries.length < 2) continue;
    entries.sort((a, b) => a.seq - b.seq);
    const trip = tripMap.get(tripId);
    const stationIds = entries.map((e) => e.stopId);
    const startSec = entries[0].dep;
    const arrivalOffsetsSec = entries.map((e) => e.arr - startSec);
    const dwellSec = entries.map((e) => Math.max(0, e.dep - e.arr));

    for (const sid of stationIds) {
      if (!stationLines.has(sid)) stationLines.set(sid, new Set());
      stationLines.get(sid).add(trip.lineId);
    }

    const headsign =
      trip.headsign ||
      rawStopMap.get(stationIds[stationIds.length - 1])?.name ||
      trip.lineId;

    const patternKey = `${trip.lineId}|${trip.direction}|${trip.serviceType}|${stationIds.join(">")}`;
    if (!patternBuckets.has(patternKey)) {
      patternBuckets.set(patternKey, {
        lineId: trip.lineId,
        direction: trip.direction,
        serviceType: trip.serviceType,
        headsign,
        stationIds,
        arrivalOffsetsSec,
        dwellSec,
        departuresSec: new Set(),
        shapeId: trip.shapeId,
      });
    }
    // Keep departures within 0..86399 for clean daily wrapping
    const normDep = ((startSec % 86400) + 86400) % 86400;
    patternBuckets.get(patternKey).departuresSec.add(normDep);

    // Track longest station sequence & shape per line (prefer direction 0)
    const existingSeq = lineStationSequences.get(trip.lineId);
    if (
      !existingSeq ||
      (trip.direction === 0 && existingSeq.dir === 1) ||
      (trip.direction === existingSeq.dir &&
        stationIds.length > existingSeq.stationIds.length)
    ) {
      lineStationSequences.set(trip.lineId, {
        dir: trip.direction,
        stationIds,
      });
    }
    if (trip.shapeId && shapeMap.has(trip.shapeId)) {
      const cand = lineShapeCandidates.get(trip.lineId);
      const pts = shapeMap.get(trip.shapeId);
      if (!cand || pts.length > cand.length) {
        lineShapeCandidates.set(trip.lineId, pts);
      }
    }
  }

  // 7. Build stations.json
  const stations = [];
  for (const [sid, lineSet] of stationLines.entries()) {
    const raw = rawStopMap.get(sid);
    if (!raw) continue;
    const lines = VALID_LINES.filter((l) => lineSet.has(l));
    stations.push({
      id: sid,
      name: raw.name,
      lat: raw.lat,
      lng: raw.lng,
      lines,
      isHub: lines.length >= 2,
    });
  }
  stations.sort((a, b) => a.name.localeCompare(b.name, "pt"));

  // 8. Build lines.json
  const lines = [];
  for (const lineId of VALID_LINES) {
    const seqInfo = lineStationSequences.get(lineId);
    if (!seqInfo) continue;
    const stationIds = seqInfo.stationIds;
    const first = rawStopMap.get(stationIds[0]);
    const last = rawStopMap.get(stationIds[stationIds.length - 1]);
    const shape =
      lineShapeCandidates.get(lineId) ||
      stationIds.map((sid) => {
        const s = rawStopMap.get(sid);
        return [s.lng, s.lat];
      });

    const routeInfo = [...routeMeta.values()].find(
      (r) => detectLineId(r) === lineId
    );
    const meta = LINE_META[lineId];
    lines.push({
      id: lineId,
      name: meta.name,
      shortName: meta.shortName,
      color:
        routeInfo?.route_color && /^[0-9A-Fa-f]{6}$/.test(routeInfo.route_color)
          ? `#${routeInfo.route_color.toUpperCase()}`
          : meta.color,
      textColor:
        routeInfo?.route_text_color &&
        /^[0-9A-Fa-f]{6}$/.test(routeInfo.route_text_color)
          ? `#${routeInfo.route_text_color.toUpperCase()}`
          : meta.textColor,
      terminals: [first?.name || stationIds[0], last?.name || stationIds.at(-1)],
      stationIds,
      shape,
    });
  }

  // 9. Build schedules.json
  const schedules = [];
  const patternCounter = new Map();
  for (const bucket of patternBuckets.values()) {
    const base = `${bucket.lineId}_${bucket.direction}`;
    const idx = patternCounter.get(base) || 0;
    patternCounter.set(base, idx + 1);
    const departuresSec = [...bucket.departuresSec].sort((a, b) => a - b);
    schedules.push({
      patternId: `${base}_${idx}`,
      lineId: bucket.lineId,
      direction: bucket.direction,
      serviceType: bucket.serviceType,
      headsign: bucket.headsign,
      stationIds: bucket.stationIds,
      arrivalOffsetsSec: bucket.arrivalOffsetsSec,
      dwellSec: bucket.dwellSec,
      departuresSec,
    });
  }

  schedules.sort((a, b) => {
    if (a.lineId !== b.lineId) return a.lineId.localeCompare(b.lineId);
    if (a.direction !== b.direction) return a.direction - b.direction;
    return b.departuresSec.length - a.departuresSec.length;
  });

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(OUT_DIR, "stations.json"),
    JSON.stringify(stations, null, 2) + "\n",
    "utf8"
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "lines.json"),
    JSON.stringify(lines, null, 2) + "\n",
    "utf8"
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "schedules.json"),
    JSON.stringify(schedules, null, 2) + "\n",
    "utf8"
  );

  console.log("✅ Conversão GTFS concluída com sucesso!");
  console.log(`   - Estações: ${stations.length}`);
  console.log(`   - Linhas:   ${lines.length} (${lines.map((l) => l.id).join(", ")})`);
  console.log(`   - Padrões:  ${schedules.length}`);
  console.log(`   - Saída em: ${OUT_DIR}`);
}

main();
