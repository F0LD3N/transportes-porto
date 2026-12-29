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
    lines: new Set(["500", "501", "502", "503", "504", "505", "506", "507", "508"]),
  },
  maia: {
    color: "#16A34A",
    textColor: "#FFFFFF",
    headwayMin: 14,
    lines: new Set(["600", "601", "602", "603", "604", "605"]),
  },
  valongo: {
    color: "#DC2626",
    textColor: "#FFFFFF",
    headwayMin: 14,
    lines: new Set(["700", "701", "702", "703", "704", "705", "706", "707"]),
  },
  gondomar: {
    color: "#9333EA",
    textColor: "#FFFFFF",
    headwayMin: 14,
    lines: new Set(["800", "801", "802", "803", "804", "805", "806"]),
  },
  gaia: {
    color: "#F97316",
    textColor: "#FFFFFF",
    headwayMin: 13,
    lines: new Set(["900", "901", "902", "903", "904", "905", "906", "907"]),
  },
  madrugada: {
    color: "#1E293B",
    textColor: "#FFFFFF",
    headwayMin: 18,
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
  return Math.round(n * 1e5) / 1e5;
}

function decimateShape(coords, maxPts = 180) {
  if (coords.length <= maxPts) return coords;
  const step = (coords.length - 1) / (maxPts - 1);
  const out = [];
  for (let i = 0; i < maxPts - 1; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  out.push(coords[coords.length - 1]);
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

  // 3. Trips — pick a small candidate set (max 15 trips per line/direction) to keep streaming RAM tiny
  const tripMeta = new Map();
  const tripCounts = new Map();
  const neededShapes = new Set();
  await streamCsv("trips.txt", (t) => {
    const info = routeIdToLine.get(t.route_id);
    if (!info) return;
    const dir = Number(t.direction_id) === 1 ? 1 : 0;
    const key = `${info.id}|${dir}`;
    const c = tripCounts.get(key) ?? 0;
    // Prefer trips with shapes and distinct shape_ids
    if (c >= 15 && (!t.shape_id || neededShapes.has(t.shape_id))) return;
    tripCounts.set(key, c + 1);
    tripMeta.set(t.trip_id, {
      lineId: info.id,
      direction: dir,
      shapeId: t.shape_id || "",
    });
    if (t.shape_id) neededShapes.add(t.shape_id);
  });

  // 4. Stream stop_times.txt only for candidate trips
  const stopsByTrip = new Map();
  await streamCsv("stop_times.txt", (st) => {
    if (!tripMeta.has(st.trip_id)) return;
    const seq = Number(st.stop_sequence);
    if (Number.isNaN(seq) || !stopMap.has(st.stop_id)) return;
    let list = stopsByTrip.get(st.trip_id);
    if (!list) {
      list = [];
      stopsByTrip.set(st.trip_id, list);
    }
    list.push({ seq, stopId: st.stop_id });
  });

  // Pick longest trip per (lineId, direction)
  const bestTripByLineDir = new Map();
  const usedShapeIds = new Set();
  for (const [tripId, entries] of stopsByTrip.entries()) {
    if (entries.length < 2) continue;
    const meta = tripMeta.get(tripId);
    const key = `${meta.lineId}|${meta.direction}`;
    const prev = bestTripByLineDir.get(key);
    if (!prev || entries.length > prev.entries.length) {
      bestTripByLineDir.set(key, {
        direction: meta.direction,
        shapeId: meta.shapeId,
        entries,
      });
    }
  }
  for (const b of bestTripByLineDir.values()) {
    if (b.shapeId) usedShapeIds.add(b.shapeId);
  }

  // 5. Stream shapes.txt only for selected shape_ids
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
    shapeMap.set(
      shapeId,
      decimateShape(pts.map((p) => [p.lng, p.lat]), 180)
    );
  }

  const buildOrderedStops = (trip) => {
    trip.entries.sort((a, b) => a.seq - b.seq);
    return trip.entries.map((e) => stopMap.get(e.stopId)).filter(Boolean);
  };

  const outputLines = [];
  for (const [groupId, meta] of Object.entries(GROUPS)) {
    for (const lineId of meta.lines) {
      const outTrip =
        bestTripByLineDir.get(`${lineId}|0`) ||
        bestTripByLineDir.get(`${lineId}|1`);
      if (!outTrip) continue;

      const stops = buildOrderedStops(outTrip);
      if (stops.length < 2) continue;

      const inTrip = bestTripByLineDir.get(`${lineId}|1`);
      const stopsInbound =
        inTrip && outTrip.direction === 0 ? buildOrderedStops(inTrip) : undefined;

      const shape =
        (outTrip.shapeId && shapeMap.get(outTrip.shapeId)) ||
        stops.map((s) => [s.lng, s.lat]);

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
        stops,
        shape,
      };
      if (stopsInbound && stopsInbound.length >= 2) {
        entry.stopsInbound = stopsInbound;
      }

      outputLines.push(entry);
    }
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(outputLines) + "\n", "utf8");
  const sizeKb = Math.round(fs.statSync(OUT_FILE).size / 1024);
  console.log(
    `✅ STCP GTFS oficial convertido! ${outputLines.length} linhas gravadas em ${OUT_FILE} (${sizeKb} KB)`
  );
}

main().catch((err) => {
  console.error("❌ Erro ao converter GTFS da STCP:", err);
  process.exit(1);
});
