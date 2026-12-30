#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const GTFS_DIR =
  process.argv[2] ||
  path.join(process.env.TEMP || "/tmp", "mdp_gtfs_2026");

const STATIONS_PATH = path.join(ROOT_DIR, "src", "data", "stations.json");
const LINES_PATH = path.join(ROOT_DIR, "src", "data", "lines.json");

const NAME_ALIASES = {
  campo_24_agosto: "24 de Agosto",
  sete_bicas: "NorteShopping I Sete Bicas",
  camara_matosinhos: "Câmara Matosinhos",
  camara_gaia: "Câmara Gaia",
  vc_vilar: "VC Fashion Outlet I Modivas",
  piedade: "Pias",
};

function norm(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

function parseCsv(content) {
  const clean = content.replace(/^\uFEFF/, "");
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = (cols[j] ?? "").trim();
    }
    rows.push(obj);
  }
  return rows;
}

function haversineMeters(lng1, lat1, lng2, lat2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Centripetal Catmull-Rom spline (alpha = 0.5) passing EXACTLY through all control points
 * with smooth, natural curves and no overshoot/loops on uneven segment lengths.
 */
function centripetalCatmullRom(points, samplesPerSeg = 7) {
  if (points.length <= 2) return points.map((p) => [round6(p[0]), round6(p[1])]);

  const alpha = 0.5;
  const midLat = points[Math.floor(points.length / 2)][1];
  const cosLat = Math.cos((midLat * Math.PI) / 180);

  // Convert to local scaled tangent space for isotropic distance parameter t
  const toLocal = ([lng, lat]) => [lng * cosLat, lat];
  const fromLocal = ([x, y]) => [round6(x / cosLat), round6(y)];

  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const tj = (ti, pi, pj) => ti + Math.pow(Math.max(1e-9, dist(pi, pj)), alpha);

  const localPts = points.map(toLocal);

  // Extrapolated phantom endpoints
  const pStart = [
    2 * localPts[0][0] - localPts[1][0],
    2 * localPts[0][1] - localPts[1][1],
  ];
  const n = localPts.length;
  const pEnd = [
    2 * localPts[n - 1][0] - localPts[n - 2][0],
    2 * localPts[n - 1][1] - localPts[n - 2][1],
  ];

  const ctrl = [pStart, ...localPts, pEnd];
  const out = [];

  for (let i = 1; i <= localPts.length - 1; i++) {
    const p0 = ctrl[i - 1];
    const p1 = ctrl[i];
    const p2 = ctrl[i + 1];
    const p3 = ctrl[i + 2];

    const t0 = 0;
    const t1 = tj(t0, p0, p1);
    const t2 = tj(t1, p1, p2);
    const t3 = tj(t2, p2, p3);

    const interp = (a, b, ta, tb, t) => {
      const span = Math.max(1e-9, tb - ta);
      const u = (t - ta) / span;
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
      const C = interp(B1, B2, t1, t2, t);
      out.push(fromLocal(C));
    }
  }

  const last = points[points.length - 1];
  out.push([round6(last[0]), round6(last[1])]);
  return out;
}

function main() {
  const stopsPath = path.join(GTFS_DIR, "stops.txt");
  const shapesPath = path.join(GTFS_DIR, "shapes.txt");
  if (!fs.existsSync(stopsPath)) {
    console.error("Missing stops.txt at:", stopsPath);
    process.exit(1);
  }

  const gtfsStops = parseCsv(fs.readFileSync(stopsPath, "utf8")).map((r) => ({
    id: r.stop_id,
    name: r.stop_name,
    lat: round6(Number(r.stop_lat)),
    lng: round6(Number(r.stop_lon)),
    norm: norm(r.stop_name),
  }));

  const gtfsByNorm = new Map(gtfsStops.map((s) => [s.norm, s]));

  // Parse shapes.txt for cross-check reporting
  const shapesById = new Map();
  if (fs.existsSync(shapesPath)) {
    for (const r of parseCsv(fs.readFileSync(shapesPath, "utf8"))) {
      if (!r.shape_id) continue;
      if (!shapesById.has(r.shape_id)) shapesById.set(r.shape_id, []);
      shapesById.get(r.shape_id).push({
        seq: Number(r.shape_pt_sequence),
        lat: round6(Number(r.shape_pt_lat)),
        lng: round6(Number(r.shape_pt_lon)),
      });
    }
    for (const pts of shapesById.values()) {
      pts.sort((a, b) => a.seq - b.seq);
    }
  }

  const stations = JSON.parse(fs.readFileSync(STATIONS_PATH, "utf8"));
  const lines = JSON.parse(fs.readFileSync(LINES_PATH, "utf8"));

  const unmatched = [];
  const shifts = [];
  const updatedStations = stations.map((st) => {
    const targetName = NAME_ALIASES[st.id] || st.name;
    const match = gtfsByNorm.get(norm(targetName));
    if (!match) {
      unmatched.push(`${st.id} (${st.name})`);
      return st;
    }
    const deltaM = Math.round(
      haversineMeters(st.lng, st.lat, match.lng, match.lat)
    );
    if (deltaM >= 50) {
      shifts.push({ id: st.id, name: st.name, gtfsName: match.name, deltaM, old: [st.lat, st.lng], next: [match.lat, match.lng] });
    }
    return {
      ...st,
      lat: match.lat,
      lng: match.lng,
    };
  });

  if (unmatched.length > 0) {
    console.error("Unmatched stations:", unmatched);
    process.exit(1);
  }

  const stationById = new Map(updatedStations.map((s) => [s.id, s]));

  // Check if Line F stations and Line D Gaia stations moved properly
  const updatedLines = lines.map((line) => {
    const ctrlPts = line.stationIds.map((id) => {
      const s = stationById.get(id);
      if (!s) throw new Error(`Missing station id ${id} in line ${line.id}`);
      return [s.lng, s.lat];
    });
    const smoothShape = centripetalCatmullRom(ctrlPts, 7);

    // Cross-check against shapes.txt (${line.id}G)
    const gtfsShape = shapesById.get(`${line.id}G`) || [];
    let maxDevM = 0;
    for (const pt of ctrlPts) {
      if (gtfsShape.length === 0) break;
      let best = Infinity;
      for (const gp of gtfsShape) {
        const d = haversineMeters(pt[0], pt[1], gp.lng, gp.lat);
        if (d < best) best = d;
      }
      if (best > maxDevM) maxDevM = best;
    }
    console.log(
      `Line ${line.id}: ${ctrlPts.length} stations -> ${smoothShape.length} smooth shape pts (GTFS ${line.id}G has ${gtfsShape.length} pts, max station-to-shape dev: ${Math.round(maxDevM)}m)`
    );

    return {
      ...line,
      shape: smoothShape,
    };
  });

  fs.writeFileSync(
    STATIONS_PATH,
    JSON.stringify(updatedStations, null, 2) + "\n",
    "utf8"
  );
  fs.writeFileSync(
    LINES_PATH,
    JSON.stringify(updatedLines, null, 2) + "\n",
    "utf8"
  );

  console.log(`\nUpdated ${updatedStations.length} stations & ${updatedLines.length} lines from official Metro do Porto GTFS.`);
  console.log(`\nLargest shifts (>= 50m): ${shifts.length}`);
  shifts
    .sort((a, b) => b.deltaM - a.deltaM)
    .slice(0, 20)
    .forEach((s) => {
      console.log(
        `  ${s.name} (${s.id} -> ${s.gtfsName}): ${s.deltaM}m  [${s.old[0]}, ${s.old[1]}] -> [${s.next[0]}, ${s.next[1]}]`
      );
    });

  console.log("\nLine F east segment check:");
  for (const id of ["rio_tinto", "campainha", "baguim", "carreira", "venda_nova", "fanzeres"]) {
    const s = stationById.get(id);
    if (s) console.log(`  ${s.name}: lat=${s.lat}, lng=${s.lng}`);
  }
  console.log("\nLine D Gaia segment check:");
  for (const id of ["hospital_santos_silva", "vila_este"]) {
    const s = stationById.get(id);
    if (s) console.log(`  ${s.name}: lat=${s.lat}, lng=${s.lng}`);
  }
}

main();
