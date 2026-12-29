#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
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
  1. Descarrega o ficheiro ZIP GTFS da STCP (opendata.porto.digital ou dados.gov.pt).
  2. Extrai os ficheiros .txt (routes.txt, stops.txt, shapes.txt, trips.txt, stop_times.txt) para:
     ${GTFS_DIR}
  3. Corre:
     node scripts/parse-stcp-gtfs.mjs
`);
  process.exit(1);
}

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
  return parseCsv(fs.readFileSync(path.join(GTFS_DIR, filename), "utf8"));
}

function roundCoord(n) {
  return Math.round(n * 1e6) / 1e6;
}

function decimateShape(coords, maxPts = 400) {
  if (coords.length <= maxPts) return coords;
  const step = (coords.length - 1) / (maxPts - 1);
  const out = [];
  for (let i = 0; i < maxPts - 1; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  out.push(coords[coords.length - 1]);
  return out;
}

function main() {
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

  const routesRaw = readCsvFile("routes.txt");
  const stopsRaw = readCsvFile("stops.txt");
  const tripsRaw = readCsvFile("trips.txt");
  const stopTimesRaw = readCsvFile("stop_times.txt");
  const shapesPath = path.join(GTFS_DIR, "shapes.txt");
  const shapesRaw = fs.existsSync(shapesPath) ? readCsvFile("shapes.txt") : [];

  // Map stops including exact street stop_code, stop_name, stop_lat, stop_lon
  const stopMap = new Map();
  for (const s of stopsRaw) {
    const lat = Number(s.stop_lat);
    const lng = Number(s.stop_lon);
    if (!s.stop_id || Number.isNaN(lat) || Number.isNaN(lng)) continue;
    stopMap.set(s.stop_id, {
      id: `stcp_${s.stop_id}`,
      code: (s.stop_code || s.stop_id).trim().toUpperCase(),
      name: s.stop_name || s.stop_id,
      lat: roundCoord(lat),
      lng: roundCoord(lng),
    });
  }

  // Map routes keeping exact route_short_name and route_long_name
  const routeIdToLine = new Map();
  const lineLongNames = new Map();
  for (const r of routesRaw) {
    const shortName = (r.route_short_name || "").trim().toUpperCase();
    const cls = classifyGroup(shortName);
    if (!cls) continue;
    routeIdToLine.set(r.route_id, { id: shortName, ...cls });
    if (r.route_long_name) {
      lineLongNames.set(shortName, r.route_long_name.trim());
    }
  }

  // Parse street-by-street shapes.txt
  const shapePts = new Map();
  for (const sp of shapesRaw) {
    if (!sp.shape_id) continue;
    const lat = Number(sp.shape_pt_lat);
    const lng = Number(sp.shape_pt_lon);
    const seq = Number(sp.shape_pt_sequence);
    if (Number.isNaN(lat) || Number.isNaN(lng) || Number.isNaN(seq)) continue;
    if (!shapePts.has(sp.shape_id)) shapePts.set(sp.shape_id, []);
    shapePts.get(sp.shape_id).push({ seq, lng: roundCoord(lng), lat: roundCoord(lat) });
  }
  const shapeMap = new Map();
  for (const [shapeId, pts] of shapePts.entries()) {
    pts.sort((a, b) => a.seq - b.seq);
    shapeMap.set(
      shapeId,
      decimateShape(pts.map((p) => [p.lng, p.lat]))
    );
  }

  // Track representative trip per (lineId, direction_id)
  const tripMeta = new Map();
  for (const t of tripsRaw) {
    const info = routeIdToLine.get(t.route_id);
    if (!info) continue;
    tripMeta.set(t.trip_id, {
      lineId: info.id,
      direction: Number(t.direction_id) === 1 ? 1 : 0,
      shapeId: t.shape_id || "",
    });
  }

  const stopsByTrip = new Map();
  for (const st of stopTimesRaw) {
    if (!tripMeta.has(st.trip_id)) continue;
    const seq = Number(st.stop_sequence);
    if (Number.isNaN(seq) || !stopMap.has(st.stop_id)) continue;
    if (!stopsByTrip.has(st.trip_id)) stopsByTrip.set(st.trip_id, []);
    stopsByTrip.get(st.trip_id).push({ seq, stopId: st.stop_id });
  }

  const bestTripByLineDir = new Map();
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

  const buildOrderedStops = (trip) => {
    trip.entries.sort((a, b) => a.seq - b.seq);
    return trip.entries.map((e) => stopMap.get(e.stopId)).filter(Boolean);
  };

  const groupOrder = Object.keys(GROUPS);
  const outputLines = [];
  for (const groupId of groupOrder) {
    const meta = GROUPS[groupId];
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
  fs.writeFileSync(OUT_FILE, JSON.stringify(outputLines, null, 2) + "\n", "utf8");
  console.log(
    `✅ STCP GTFS convertido com sucesso! ${outputLines.length} linhas (com stop_code, sentidos e shapes) gravadas em ${OUT_FILE}`
  );
}

main();
