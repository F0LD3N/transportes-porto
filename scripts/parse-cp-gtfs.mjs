#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const GTFS_DIR =
  process.argv[2] || path.join(process.env.TEMP || "/tmp", "cp_gtfs");
const OUT_DIR = path.join(ROOT_DIR, "src", "data");

const LINE_META = {
  AV: {
    id: "AV",
    name: "Linha de Aveiro",
    shortName: "AV",
    color: "#F59E0B",
    textColor: "#18181B",
  },
  BR: {
    id: "BR",
    name: "Linha de Braga",
    shortName: "BR",
    color: "#16A34A",
    textColor: "#FFFFFF",
  },
  GU: {
    id: "GU",
    name: "Linha de Guimarães",
    shortName: "GU",
    color: "#DC2626",
    textColor: "#FFFFFF",
  },
  MA: {
    id: "MA",
    name: "Linha do Marco",
    shortName: "MA",
    color: "#2563EB",
    textColor: "#FFFFFF",
  },
};

const VALID_LINES = ["AV", "BR", "GU", "MA"];

// Map official CP Urbanos route endpoints (from route_id: 25-FROM-TO)
const AV_ENDPOINTS = new Set(["94_38000", "94_38299"]); // Aveiro, Ovar
const BR_ENDPOINTS = new Set(["94_29157"]); // Braga
const GU_ENDPOINTS = new Set(["94_24000"]); // Guimarães
const MA_ENDPOINTS = new Set(["94_9001", "94_8318", "94_8086"]); // Marco de Canaveses, Penafiel, Valongo
const PORTO_HUBS = new Set(["94_1008", "94_2006"]); // Porto São Bento, Porto Campanhã

function classifyCpRoute(routeId) {
  const parts = routeId.split("-");
  if (parts.length !== 3) return null;
  const from = parts[1];
  const to = parts[2];

  // Aveiro line (including Ovar/Campanhã/São Bento/Aveiro/Leça do Balio short-turns)
  if (AV_ENDPOINTS.has(to) && (PORTO_HUBS.has(from) || AV_ENDPOINTS.has(from))) {
    return { lineId: "AV", direction: from === "94_38000" ? 1 : 0 };
  }
  if (AV_ENDPOINTS.has(from) && PORTO_HUBS.has(to)) {
    return { lineId: "AV", direction: 1 };
  }

  // Braga line (São Bento <-> Braga, Famalicão <-> Braga)
  if (BR_ENDPOINTS.has(to) && (PORTO_HUBS.has(from) || from === "94_5074")) {
    return { lineId: "BR", direction: 0 };
  }
  if (BR_ENDPOINTS.has(from) && (PORTO_HUBS.has(to) || to === "94_5074")) {
    return { lineId: "BR", direction: 1 };
  }

  // Guimarães line (São Bento <-> Guimarães)
  if (GU_ENDPOINTS.has(to) && PORTO_HUBS.has(from)) {
    return { lineId: "GU", direction: 0 };
  }
  if (GU_ENDPOINTS.has(from) && PORTO_HUBS.has(to)) {
    return { lineId: "GU", direction: 1 };
  }

  // Marco de Canaveses line (São Bento <-> Marco / Penafiel / Valongo)
  if (MA_ENDPOINTS.has(to) && PORTO_HUBS.has(from)) {
    return { lineId: "MA", direction: 0 };
  }
  if (MA_ENDPOINTS.has(from) && PORTO_HUBS.has(to)) {
    return { lineId: "MA", direction: 1 };
  }

  return null;
}

function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

function parseCsv(content) {
  const clean = content.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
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
      if (clean[i + 1] === "\n") i++;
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
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.length === 1 && r[0].trim() === "") continue;
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = (r[j] ?? "").trim();
    }
    out.push(obj);
  }
  return out;
}

function parseGtfsTime(str) {
  if (!str) return null;
  const p = str.split(":").map(Number);
  if (p.length !== 3 || p.some((n) => Number.isNaN(n))) return null;
  return p[0] * 3600 + p[1] * 60 + p[2];
}

function ymdToDate(ymd) {
  return new Date(
    Date.UTC(
      Number(ymd.slice(0, 4)),
      Number(ymd.slice(4, 6)) - 1,
      Number(ymd.slice(6, 8))
    )
  );
}

function dateToYmd(d) {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

function centripetalCatmullRom(points, samplesPerSeg = 7) {
  if (points.length <= 2) return points.map((p) => [round6(p[0]), round6(p[1])]);
  const alpha = 0.5;
  const midLat = points[Math.floor(points.length / 2)][1];
  const cosLat = Math.cos((midLat * Math.PI) / 180);
  const toLocal = ([lng, lat]) => [lng * cosLat, lat];
  const fromLocal = ([x, y]) => [round6(x / cosLat), round6(y)];
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const tj = (ti, pi, pj) => ti + Math.pow(Math.max(1e-9, dist(pi, pj)), alpha);
  const localPts = points.map(toLocal);
  const n = localPts.length;
  const ctrl = [
    [2 * localPts[0][0] - localPts[1][0], 2 * localPts[0][1] - localPts[1][1]],
    ...localPts,
    [
      2 * localPts[n - 1][0] - localPts[n - 2][0],
      2 * localPts[n - 1][1] - localPts[n - 2][1],
    ],
  ];
  const out = [];
  for (let i = 1; i <= n - 1; i++) {
    const p0 = ctrl[i - 1];
    const p1 = ctrl[i];
    const p2 = ctrl[i + 1];
    const p3 = ctrl[i + 2];
    const t0 = 0;
    const t1 = tj(t0, p0, p1);
    const t2 = tj(t1, p1, p2);
    const t3 = tj(t2, p2, p3);
    const interp = (a, b, ta, tb, t) => {
      const u = (t - ta) / Math.max(1e-9, tb - ta);
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    };
    for (let s = 0; s < samplesPerSeg; s++) {
      if (s === 0) {
        out.push([round6(points[i - 1][0]), round6(points[i - 1][1])]);
        continue;
      }
      const t = t1 + (s / samplesPerSeg) * (t2 - t1);
      const A1 = interp(p0, p1, t0, t1, t);
      const A2 = interp(p1, p2, t1, t2, t);
      const A3 = interp(p2, p3, t2, t3, t);
      const B1 = interp(A1, A2, t0, t2, t);
      const B2 = interp(A2, A3, t1, t3, t);
      out.push(fromLocal(interp(B1, B2, t1, t2, t)));
    }
  }
  out.push([round6(points[n - 1][0]), round6(points[n - 1][1])]);
  return out;
}

const NICE_NAME_MAP = {
  "Porto Sao Bento": "Porto São Bento",
  "Porto Campanha": "Porto Campanhã",
  "Guimaraes": "Guimarães",
  "Vila Nova de Famalicao": "Vila Nova de Famalicão",
  "Vila Nova de Gaia - Devesas": "Vila Nova de Gaia - Devesas",
  "Marco de Canaveses": "Marco de Canaveses",
  "Leca do Balio": "Leça do Balio",
  "Sao Romao": "São Romão",
  "S. Romao": "São Romão",
};

function cleanStopName(name) {
  return NICE_NAME_MAP[name] || name;
}

function main() {
  const routesRaw = parseCsv(fs.readFileSync(path.join(GTFS_DIR, "routes.txt"), "utf8"));
  const stopsRaw = parseCsv(fs.readFileSync(path.join(GTFS_DIR, "stops.txt"), "utf8"));
  const calendarRaw = parseCsv(fs.readFileSync(path.join(GTFS_DIR, "calendar.txt"), "utf8"));
  const calDatesRaw = fs.existsSync(path.join(GTFS_DIR, "calendar_dates.txt"))
    ? parseCsv(fs.readFileSync(path.join(GTFS_DIR, "calendar_dates.txt"), "utf8"))
    : [];
  const tripsRaw = parseCsv(fs.readFileSync(path.join(GTFS_DIR, "trips.txt"), "utf8"));
  const stopTimesRaw = parseCsv(fs.readFileSync(path.join(GTFS_DIR, "stop_times.txt"), "utf8"));

  const stopMapRaw = new Map();
  for (const s of stopsRaw) {
    const lat = Number(s.stop_lat);
    const lng = Number(s.stop_lon);
    if (!s.stop_id || Number.isNaN(lat) || Number.isNaN(lng)) continue;
    stopMapRaw.set(s.stop_id, {
      id: `cp_${s.stop_id}`,
      rawId: s.stop_id,
      name: cleanStopName(s.stop_name || s.stop_id),
      lat: round6(lat),
      lng: round6(lng),
    });
  }

  // Classify Urbanos Porto routes
  const routeClassMap = new Map();
  for (const r of routesRaw) {
    if (r.route_short_name !== "U") continue;
    const cls = classifyCpRoute(r.route_id);
    if (cls) routeClassMap.set(r.route_id, cls);
  }

  // Pick representative weekday, saturday, and sunday dates inside the feed's valid range
  const targetTrips = tripsRaw.filter((t) => routeClassMap.has(t.route_id));
  const usedServiceIds = new Set(targetTrips.map((t) => t.service_id));

  let minStart = "99999999";
  let maxEnd = "00000000";
  const calByService = new Map();
  for (const c of calendarRaw) {
    if (!usedServiceIds.has(c.service_id)) continue;
    calByService.set(c.service_id, c);
    if (c.start_date < minStart) minStart = c.start_date;
    if (c.end_date > maxEnd) maxEnd = c.end_date;
  }

  const calDatesByService = new Map();
  for (const cd of calDatesRaw) {
    if (!usedServiceIds.has(cd.service_id)) continue;
    if (!calDatesByService.has(cd.service_id)) calDatesByService.set(cd.service_id, new Map());
    calDatesByService.get(cd.service_id).set(cd.date, Number(cd.exception_type));
    if (cd.date < minStart) minStart = cd.date;
    if (cd.date > maxEnd) maxEnd = cd.date;
  }

  function activeServicesOn(ymd, dow) {
    const active = new Set();
    const dowKeys = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    const dk = dowKeys[dow];
    for (const sid of usedServiceIds) {
      let isActive = false;
      const c = calByService.get(sid);
      if (c && ymd >= c.start_date && ymd <= c.end_date && c[dk] === "1") {
        isActive = true;
      }
      const ex = calDatesByService.get(sid)?.get(ymd);
      if (ex === 1) isActive = true;
      if (ex === 2) isActive = false;
      if (isActive) active.add(sid);
    }
    return active;
  }

  // Pick dates near the middle of the feed range (or today if within range) that maximize active Urbanos trips
  const todayYmd = dateToYmd(new Date());
  const startD = ymdToDate(todayYmd >= minStart && todayYmd <= maxEnd ? todayYmd : minStart);
  const sampleDates = { weekday: null, saturday: null, sunday: null };
  const tripCountForDate = (activeSet) =>
    targetTrips.reduce((acc, t) => acc + (activeSet.has(t.service_id) ? 1 : 0), 0);

  for (let offset = 0; offset < 28; offset++) {
    const d = new Date(startD.getTime() + offset * 86400_000);
    const ymd = dateToYmd(d);
    if (ymd > maxEnd) break;
    const dow = d.getUTCDay();
    const bucket = dow === 0 ? "sunday" : dow === 6 ? "saturday" : "weekday";
    const activeSet = activeServicesOn(ymd, dow);
    const count = tripCountForDate(activeSet);
    if (!sampleDates[bucket] || count > sampleDates[bucket].count) {
      sampleDates[bucket] = { ymd, activeSet, count };
    }
  }

  console.log("Representative dates:", {
    weekday: `${sampleDates.weekday?.ymd} (${sampleDates.weekday?.count} trips)`,
    saturday: `${sampleDates.saturday?.ymd} (${sampleDates.saturday?.count} trips)`,
    sunday: `${sampleDates.sunday?.ymd} (${sampleDates.sunday?.count} trips)`,
  });

  // Group stop_times by trip_id for target trips
  const tripMeta = new Map(targetTrips.map((t) => [t.trip_id, t]));
  const stByTrip = new Map();
  for (const st of stopTimesRaw) {
    if (!tripMeta.has(st.trip_id)) continue;
    const arr = parseGtfsTime(st.arrival_time);
    const dep = parseGtfsTime(st.departure_time);
    const seq = Number(st.stop_sequence);
    const s = stopMapRaw.get(st.stop_id);
    if (!s || arr === null || dep === null || Number.isNaN(seq)) continue;
    if (!stByTrip.has(st.trip_id)) stByTrip.set(st.trip_id, []);
    stByTrip.get(st.trip_id).push({ seq, stopId: s.id, arr, dep: Math.max(dep, arr) });
  }

  const patternBuckets = new Map();
  const stationLines = new Map();
  const lineLongestSeq = new Map();

  for (const dayType of ["weekday", "saturday", "sunday"]) {
    const info = sampleDates[dayType];
    if (!info) continue;
    for (const trip of targetTrips) {
      if (!info.activeSet.has(trip.service_id)) continue;
      const entries = stByTrip.get(trip.trip_id);
      if (!entries || entries.length < 2) continue;
      entries.sort((a, b) => a.seq - b.seq);

      const cls = routeClassMap.get(trip.route_id);
      const stationIds = entries.map((e) => e.stopId);
      const startSec = entries[0].dep;
      const arrivalOffsetsSec = entries.map((e) => e.arr - startSec);
      const dwellSec = entries.map((e) => Math.max(15, e.dep - e.arr));

      for (const sid of stationIds) {
        if (!stationLines.has(sid)) stationLines.set(sid, new Set());
        stationLines.get(sid).add(cls.lineId);
      }

      const lastRaw = stopMapRaw.get(stationIds[stationIds.length - 1].replace(/^cp_/, ""));
      const headsign = lastRaw?.name || trip.trip_headsign || cls.lineId;

      const key = `${cls.lineId}|${cls.direction}|${dayType}|${stationIds.join(">")}`;
      if (!patternBuckets.has(key)) {
        patternBuckets.set(key, {
          lineId: cls.lineId,
          direction: cls.direction,
          serviceType: dayType,
          headsign,
          stationIds,
          arrivalOffsetsSec,
          dwellSec,
          departuresSec: new Set(),
        });
      }
      const normDep = ((startSec % 86400) + 86400) % 86400;
      patternBuckets.get(key).departuresSec.add(normDep);

      const prev = lineLongestSeq.get(cls.lineId);
      if (
        !prev ||
        (cls.direction === 0 && prev.dir === 1 && stationIds.length >= prev.stationIds.length) ||
        (cls.direction === prev.dir && stationIds.length > prev.stationIds.length)
      ) {
        lineLongestSeq.set(cls.lineId, { dir: cls.direction, stationIds });
      }
    }
  }

  // Build cp-stations.json
  const stopByPrefixedId = new Map(
    [...stopMapRaw.values()].map((s) => [s.id, s])
  );
  const cpStations = [];
  for (const [sid, lineSet] of stationLines.entries()) {
    const raw = stopByPrefixedId.get(sid);
    if (!raw) continue;
    const lines = VALID_LINES.filter((l) => lineSet.has(l));
    cpStations.push({
      id: sid,
      name: raw.name,
      lat: raw.lat,
      lng: raw.lng,
      lines,
      isHub: lines.length >= 2,
    });
  }
  cpStations.sort((a, b) => a.name.localeCompare(b.name, "pt"));

  // Build cp-lines.json with smooth Catmull-Rom shapes
  const cpLines = [];
  for (const lineId of VALID_LINES) {
    const seq = lineLongestSeq.get(lineId);
    if (!seq) {
      throw new Error(`No trips found for CP line ${lineId}`);
    }
    const orderedIds = seq.dir === 1 ? [...seq.stationIds].reverse() : seq.stationIds;
    const ctrlPts = orderedIds.map((sid) => {
      const s = stopByPrefixedId.get(sid);
      return [s.lng, s.lat];
    });
    const smoothShape = centripetalCatmullRom(ctrlPts, 7);
    const meta = LINE_META[lineId];
    const first = stopByPrefixedId.get(orderedIds[0]);
    const last = stopByPrefixedId.get(orderedIds[orderedIds.length - 1]);
    cpLines.push({
      ...meta,
      terminals: [first.name, last.name],
      stationIds: orderedIds,
      shape: smoothShape,
    });
  }

  // Build cp-schedules.json
  const cpSchedules = [];
  const counter = new Map();
  for (const b of patternBuckets.values()) {
    const base = `${b.lineId}_${b.direction}_${b.serviceType}`;
    const idx = counter.get(base) || 0;
    counter.set(base, idx + 1);
    cpSchedules.push({
      patternId: `${base}_${idx}`,
      lineId: b.lineId,
      direction: b.direction,
      serviceType: b.serviceType,
      headsign: b.headsign,
      stationIds: b.stationIds,
      arrivalOffsetsSec: b.arrivalOffsetsSec,
      dwellSec: b.dwellSec,
      departuresSec: [...b.departuresSec].sort((a, b) => a - b),
    });
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(OUT_DIR, "cp-stations.json"),
    JSON.stringify(cpStations, null, 2) + "\n",
    "utf8"
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "cp-lines.json"),
    JSON.stringify(cpLines, null, 2) + "\n",
    "utf8"
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "cp-schedules.json"),
    JSON.stringify(cpSchedules, null, 2) + "\n",
    "utf8"
  );

  console.log(`\nCP Urbanos do Porto GTFS parsed successfully:`);
  console.log(`  Stations: ${cpStations.length}`);
  console.log(`  Lines: ${cpLines.length}`);
  for (const l of cpLines) {
    console.log(`    ${l.id} (${l.name}): ${l.terminals[0]} ↔ ${l.terminals[1]} · ${l.stationIds.length} stops · ${l.shape.length} shape pts`);
  }
  console.log(`  Patterns: ${cpSchedules.length}`);
}

main();
