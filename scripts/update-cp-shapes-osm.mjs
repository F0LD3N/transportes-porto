import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const LINES_PATH = path.join(ROOT, "src", "data", "cp-lines.json");
const STATIONS_PATH = path.join(ROOT, "src", "data", "cp-stations.json");

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const OVERPASS_QUERY = `[out:json][timeout:60];(way["railway"="rail"](40.62,-8.72,41.58,-8.12););out body;>;out skel qt;`;

const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const SIMPLIFY_TOLERANCE_M = 3.5;

function haversineMeters(lng1, lat1, lng2, lat2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) *
      Math.cos(lat2 * DEG_TO_RAD) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

function pointToSegmentProjection(px, py, ax, ay, bx, by) {
  const refLat = ((ay + by + py) / 3) * DEG_TO_RAD;
  const mPerDegLat = EARTH_RADIUS_M * DEG_TO_RAD;
  const mPerDegLng = EARTH_RADIUS_M * DEG_TO_RAD * Math.cos(refLat);

  const ux = (bx - ax) * mPerDegLng;
  const uy = (by - ay) * mPerDegLat;
  const wx = (px - ax) * mPerDegLng;
  const wy = (py - ay) * mPerDegLat;

  const segLenSq = ux * ux + uy * uy;
  let t = 0;
  if (segLenSq > 1e-12) {
    t = Math.max(0, Math.min(1, (wx * ux + wy * uy) / segLenSq));
  }

  const projLng = ax + t * (bx - ax);
  const projLat = ay + t * (by - ay);
  const dx = (px - projLng) * mPerDegLng;
  const dy = (py - projLat) * mPerDegLat;
  const distM = Math.hypot(dx, dy);
  return { t, lng: projLng, lat: projLat, distM };
}

function projectPointOntoPolyline(coords, lng, lat) {
  let best = {
    segIndex: 0,
    t: 0,
    lng: coords[0][0],
    lat: coords[0][1],
    distM: Infinity,
    cumDistM: 0,
  };
  let running = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const [ax, ay] = coords[i];
    const [bx, by] = coords[i + 1];
    const segLen = haversineMeters(ax, ay, bx, by);
    const p = pointToSegmentProjection(lng, lat, ax, ay, bx, by);
    if (p.distM < best.distM) {
      best = {
        segIndex: i,
        t: p.t,
        lng: p.lng,
        lat: p.lat,
        distM: p.distM,
        cumDistM: running + p.t * segLen,
      };
    }
    running += segLen;
  }
  return best;
}

function perpendicularDistanceM(px, py, ax, ay, bx, by) {
  return pointToSegmentProjection(px, py, ax, ay, bx, by).distM;
}

function simplifyPolylineDP(coords, toleranceM) {
  if (coords.length <= 2) return coords;
  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;

  const stack = [[0, coords.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    let maxDist = -1;
    let maxIdx = -1;
    const [ax, ay] = coords[start];
    const [bx, by] = coords[end];
    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistanceM(coords[i][0], coords[i][1], ax, ay, bx, by);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > toleranceM && maxIdx !== -1) {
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

function polylineLengthM(coords) {
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    total += haversineMeters(
      coords[i][0],
      coords[i][1],
      coords[i + 1][0],
      coords[i + 1][1]
    );
  }
  return total;
}

class MinHeap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(node, dist) {
    this.items.push([dist, node]);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent][0] <= this.items[i][0]) break;
      const tmp = this.items[parent];
      this.items[parent] = this.items[i];
      this.items[i] = tmp;
      i = parent;
    }
  }
  pop() {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      while (true) {
        let smallest = i;
        const left = i * 2 + 1;
        const right = i * 2 + 2;
        if (left < n && this.items[left][0] < this.items[smallest][0]) smallest = left;
        if (right < n && this.items[right][0] < this.items[smallest][0]) smallest = right;
        if (smallest === i) break;
        const tmp = this.items[smallest];
        this.items[smallest] = this.items[i];
        this.items[i] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

async function fetchOverpassRailData() {
  let lastError = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      console.log(`Fetching OSM rail ways from ${endpoint}...`);
      const t0 = Date.now();
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "TransportesPortoLive/1.0",
          Accept: "application/json",
        },
        body: "data=" + encodeURIComponent(OVERPASS_QUERY),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const json = await res.json();
      console.log(`Received ${json.elements.length} elements in ${Date.now() - t0}ms`);
      return json;
    } catch (err) {
      console.warn(`Failed on ${endpoint}: ${err.message}`);
      lastError = err;
    }
  }
  throw lastError ?? new Error("All Overpass endpoints failed");
}

function getEdgeWeightMultiplier(tags) {
  const service = tags?.service;
  if (!service) return 1.0;
  if (service === "crossover") return 2.5;
  if (service === "siding" || service === "spur" || service === "yard") return 6.0;
  return 2.0;
}

function isExcludedWay(tags) {
  if (!tags) return false;
  if (tags.gauge === "1000") return true;
  if (tags.abandoned === "yes") return true;
  if (tags.disused === "yes") return true;
  if (tags.construction === "yes") return true;
  if (tags.razed === "yes") return true;
  return false;
}

function buildRailGraph(osmData) {
  const nodes = new Map();
  for (const el of osmData.elements) {
    if (el.type === "node") {
      nodes.set(el.id, { id: el.id, lng: el.lon, lat: el.lat, isMain: false });
    }
  }

  const adj = new Map();
  const addEdge = (a, b, weight) => {
    let listA = adj.get(a);
    if (!listA) {
      listA = [];
      adj.set(a, listA);
    }
    listA.push([b, weight]);
  };

  let includedWays = 0;
  let excludedWays = 0;
  let edgeCount = 0;

  for (const el of osmData.elements) {
    if (el.type !== "way" || !Array.isArray(el.nodes) || el.nodes.length < 2) continue;
    if (isExcludedWay(el.tags)) {
      excludedWays++;
      continue;
    }
    includedWays++;
    const mult = getEdgeWeightMultiplier(el.tags);
    const isMain = !el.tags?.service;

    for (let i = 0; i < el.nodes.length - 1; i++) {
      const aId = el.nodes[i];
      const bId = el.nodes[i + 1];
      const nA = nodes.get(aId);
      const nB = nodes.get(bId);
      if (!nA || !nB) continue;
      if (isMain) {
        nA.isMain = true;
        nB.isMain = true;
      }
      const dist = haversineMeters(nA.lng, nA.lat, nB.lng, nB.lat);
      const w = dist * mult;
      addEdge(aId, bId, w);
      addEdge(bId, aId, w);
      edgeCount++;
    }
  }

  // Keep only connected nodes in an array for fast spatial lookup
  const graphNodes = [];
  for (const id of adj.keys()) {
    const n = nodes.get(id);
    if (n) graphNodes.push(n);
  }

  console.log(
    `Graph built: ${includedWays} ways included (${excludedWays} excluded), ${graphNodes.length} nodes, ${edgeCount} undirected edges`
  );
  return { nodes, graphNodes, adj };
}

function findNearestCandidates(graphNodes, lng, lat, k = 5, maxRadiusM = 250, preferMain = true) {
  const scored = [];
  for (const n of graphNodes) {
    const d = haversineMeters(lng, lat, n.lng, n.lat);
    if (d <= maxRadiusM) {
      const penalty = preferMain && !n.isMain ? 120 : 0;
      scored.push({ node: n, distM: d, score: d + penalty });
    }
  }
  scored.sort((a, b) => a.score - b.score);

  if (scored.length === 0) {
    // Fallback without radius limit so we can diagnose accurately
    for (const n of graphNodes) {
      const d = haversineMeters(lng, lat, n.lng, n.lat);
      const penalty = preferMain && !n.isMain ? 120 : 0;
      scored.push({ node: n, distM: d, score: d + penalty });
    }
    scored.sort((a, b) => a.score - b.score);
  }

  return scored.slice(0, k);
}

function turnCosAngle(nPrev, nCur, nNext) {
  const cosLat = Math.cos(nCur.lat * DEG_TO_RAD);
  const ux = (nCur.lng - nPrev.lng) * cosLat;
  const uy = nCur.lat - nPrev.lat;
  const vx = (nNext.lng - nCur.lng) * cosLat;
  const vy = nNext.lat - nCur.lat;
  const lu = Math.hypot(ux, uy);
  const lv = Math.hypot(vx, vy);
  if (lu < 1e-9 || lv < 1e-9) return 1;
  return (ux * vx + uy * vy) / (lu * lv);
}

function dijkstraMultiSourceToTargets(nodes, adj, startEntries, targetEntries, allowFreeReversalAtStart = false) {
  const targetMap = new Map();
  for (const t of targetEntries) {
    targetMap.set(t.node.id, t.distM);
  }

  // Edge-state Dijkstra: state is `${prevId}:${curId}` (or `start:${curId}` if free heading at start)
  const dist = new Map();
  const prevState = new Map();
  const stateNode = new Map();
  const heap = new MinHeap();

  for (const s of startEntries) {
    const initCost = s.initialCost ?? 0;
    const key = allowFreeReversalAtStart || s.prevNodeId == null ? `start:${s.node.id}` : `${s.prevNodeId}:${s.node.id}`;
    if (!dist.has(key) || initCost < dist.get(key)) {
      dist.set(key, initCost);
      stateNode.set(key, s.node.id);
      heap.push(key, initCost);
    }
  }

  let bestEndKey = null;
  let bestEndScore = Infinity;

  while (heap.size > 0) {
    const [d, stateKey] = heap.pop();
    if (d !== dist.get(stateKey)) continue;
    if (d >= bestEndScore) break;

    const u = stateNode.get(stateKey);
    if (targetMap.has(u)) {
      const total = d + targetMap.get(u) * 0.15;
      if (total < bestEndScore) {
        bestEndScore = total;
        bestEndKey = stateKey;
      }
    }

    const colon = stateKey.indexOf(":");
    const pStr = stateKey.slice(0, colon);
    const prevId = pStr === "start" ? null : Number(pStr);
    const nPrev = prevId !== null ? nodes.get(prevId) : null;
    const nCur = nodes.get(u);

    const neighbors = adj.get(u);
    if (!neighbors) continue;
    for (const [v, w] of neighbors) {
      let turnPenalty = 0;
      if (prevId !== null) {
        if (v === prevId) {
          turnPenalty = 5000;
        } else if (nPrev && nCur) {
          const nNext = nodes.get(v);
          if (nNext) {
            const cosA = turnCosAngle(nPrev, nCur, nNext);
            if (cosA < -0.3) turnPenalty = 3500;
            else if (cosA < 0.2) turnPenalty = 400;
          }
        }
      }
      const nextKey = `${u}:${v}`;
      const nd = d + w + turnPenalty;
      if (nd < (dist.get(nextKey) ?? Infinity)) {
        dist.set(nextKey, nd);
        prevState.set(nextKey, stateKey);
        stateNode.set(nextKey, v);
        heap.push(nextKey, nd);
      }
    }
  }

  if (bestEndKey === null) return null;

  const pathIds = [];
  let curKey = bestEndKey;
  while (curKey !== undefined) {
    pathIds.push(stateNode.get(curKey));
    curKey = prevState.get(curKey);
  }
  pathIds.reverse();
  return { pathIds, cost: dist.get(bestEndKey) };
}

function dedupeCoords(coords) {
  const out = [];
  for (const pt of coords) {
    const rounded = [round6(pt[0]), round6(pt[1])];
    const prev = out[out.length - 1];
    if (!prev || Math.abs(prev[0] - rounded[0]) > 1e-7 || Math.abs(prev[1] - rounded[1]) > 1e-7) {
      out.push(rounded);
    }
  }
  return out;
}

function slicePolylineByProjections(coords, projStart, projEnd) {
  if (coords.length < 2) return coords;
  if (projEnd.cumDistM <= projStart.cumDistM) {
    return [
      [projStart.lng, projStart.lat],
      [projEnd.lng, projEnd.lat],
    ];
  }
  const sliced = [[projStart.lng, projStart.lat]];
  for (let i = projStart.segIndex + 1; i <= projEnd.segIndex; i++) {
    sliced.push(coords[i]);
  }
  sliced.push([projEnd.lng, projEnd.lat]);
  return dedupeCoords(sliced);
}

async function main() {
  const lines = JSON.parse(fs.readFileSync(LINES_PATH, "utf8"));
  const stations = JSON.parse(fs.readFileSync(STATIONS_PATH, "utf8"));
  const stationMap = new Map(stations.map((s) => [s.id, s]));

  const osmData = await fetchOverpassRailData();
  const { nodes, graphNodes, adj } = buildRailGraph(osmData);

  // Store canonical snapped coordinates per station across all lines
  const snappedStationCoords = new Map();
  const snapWarnings = [];

  // Process lines in order (AV first so shared trunk São Bento -> Campanhã is established cleanly)
  const rawLineSegments = new Map();

  for (const line of lines) {
    console.log(`\nRouting ${line.id} (${line.name}, ${line.stationIds.length} stations)...`);
    const segments = [];
    let currentStartNodeId = null;
    let currentPrevNodeId = null;

    for (let i = 0; i < line.stationIds.length - 1; i++) {
      const fromId = line.stationIds[i];
      const toId = line.stationIds[i + 1];
      const fromSt = stationMap.get(fromId);
      const toSt = stationMap.get(toId);
      if (!fromSt || !toSt) {
        throw new Error(`Missing station metadata: ${fromId} -> ${toId} on ${line.id}`);
      }

      const isFirst = i === 0;
      const isLast = i === line.stationIds.length - 2;

      const startCandidates =
        currentStartNodeId !== null
          ? [
              {
                node: nodes.get(currentStartNodeId),
                prevNodeId: currentPrevNodeId,
                distM: 0,
                initialCost: 0,
              },
            ]
          : findNearestCandidates(graphNodes, fromSt.lng, fromSt.lat, 5, 250, true).map((c) => ({
              node: c.node,
              prevNodeId: null,
              distM: c.distM,
              initialCost: c.distM * 0.15,
            }));

      const targetCandidates = findNearestCandidates(
        graphNodes,
        toSt.lng,
        toSt.lat,
        5,
        250,
        !isLast
      );

      if (startCandidates.length === 0 || targetCandidates.length === 0) {
        throw new Error(`No OSM rail nodes near ${fromSt.name} -> ${toSt.name} on ${line.id}`);
      }

      let result = dijkstraMultiSourceToTargets(
        nodes,
        adj,
        startCandidates,
        targetCandidates,
        false
      );
      if (!result) {
        throw new Error(
          `No rail path found between ${fromId} (${fromSt.name}) and ${toId} (${toSt.name}) on ${line.id}`
        );
      }

      // If continuing from the previous track forced a switchback/reversal (> 1000 penalty),
      // re-route allowing departure from any platform track at `fromSt` with free heading
      // (e.g. Porto São Bento trains physically reversing at Campanhã onto Ponte de São João).
      if (currentStartNodeId !== null && result.cost > 2500) {
        const directEst = haversineMeters(fromSt.lng, fromSt.lat, toSt.lng, toSt.lat);
        if (result.cost - directEst > 2200) {
          const freeStartCandidates = findNearestCandidates(
            graphNodes,
            fromSt.lng,
            fromSt.lat,
            8,
            120,
            true
          ).map((c) => ({
            node: c.node,
            prevNodeId: null,
            distM: c.distM,
            initialCost: c.distM * 0.15,
          }));
          const altResult = dijkstraMultiSourceToTargets(
            nodes,
            adj,
            freeStartCandidates,
            targetCandidates,
            true
          );
          if (altResult && altResult.cost + 2000 < result.cost) {
            console.log(
              `  [reversal/platform switch] ${fromSt.name} -> ${toSt.name}: cost ${result.cost.toFixed(0)} -> ${altResult.cost.toFixed(0)}`
            );
            result = altResult;
          }
        }
      }

      const rawCoords = result.pathIds.map((nid) => {
        const n = nodes.get(nid);
        return [n.lng, n.lat];
      });

      const fromProj = projectPointOntoPolyline(rawCoords, fromSt.lng, fromSt.lat);
      const toProj = projectPointOntoPolyline(rawCoords, toSt.lng, toSt.lat);

      if (isFirst && fromProj.distM > 250) {
        snapWarnings.push(`${line.id} ${fromId} (${fromSt.name}): ${fromProj.distM.toFixed(1)}m`);
      }
      if (toProj.distM > 250) {
        snapWarnings.push(`${line.id} ${toId} (${toSt.name}): ${toProj.distM.toFixed(1)}m`);
      }

      if (!snappedStationCoords.has(fromId)) {
        snappedStationCoords.set(fromId, {
          lng: round6(fromProj.lng),
          lat: round6(fromProj.lat),
          distM: fromProj.distM,
        });
      }
      if (!snappedStationCoords.has(toId)) {
        snappedStationCoords.set(toId, {
          lng: round6(toProj.lng),
          lat: round6(toProj.lat),
          distM: toProj.distM,
        });
      }

      const segCoords = slicePolylineByProjections(rawCoords, fromProj, toProj);
      segments.push({ fromId, toId, rawSeg: segCoords });

      currentStartNodeId = result.pathIds[result.pathIds.length - 1];
      currentPrevNodeId =
        result.pathIds.length >= 2 ? result.pathIds[result.pathIds.length - 2] : null;
    }

    rawLineSegments.set(line.id, segments);
  }

  // Update station coordinates to canonical snapped points on the real rail track
  let maxSnapDistM = 0;
  let maxSnapStation = "";
  for (const st of stations) {
    const snap = snappedStationCoords.get(st.id);
    if (!snap) {
      console.warn(`Station ${st.id} (${st.name}) not traversed by any CP line`);
      continue;
    }
    if (snap.distM > maxSnapDistM) {
      maxSnapDistM = snap.distM;
      maxSnapStation = `${st.id} (${st.name})`;
    }
    st.lat = snap.lat;
    st.lng = snap.lng;
  }

  // Build final simplified line shapes anchored at exact canonical station coordinates
  for (const line of lines) {
    const segments = rawLineSegments.get(line.id);
    const fullCoords = [];

    for (const seg of segments) {
      const fromSnap = snappedStationCoords.get(seg.fromId);
      const toSnap = snappedStationCoords.get(seg.toId);
      const anchored = [
        [fromSnap.lng, fromSnap.lat],
        ...seg.rawSeg.slice(1, -1),
        [toSnap.lng, toSnap.lat],
      ];
      const simplified = simplifyPolylineDP(dedupeCoords(anchored), SIMPLIFY_TOLERANCE_M);
      for (const pt of simplified) {
        const rounded = [round6(pt[0]), round6(pt[1])];
        const prev = fullCoords[fullCoords.length - 1];
        if (!prev || Math.abs(prev[0] - rounded[0]) > 1e-7 || Math.abs(prev[1] - rounded[1]) > 1e-7) {
          fullCoords.push(rounded);
        }
      }
    }

    line.shape = fullCoords;
  }

  fs.writeFileSync(LINES_PATH, JSON.stringify(lines, null, 2) + "\n", "utf8");
  fs.writeFileSync(STATIONS_PATH, JSON.stringify(stations, null, 2) + "\n", "utf8");

  // Diagnostics
  console.log("\n=== DIAGNOSTIC REPORT ===");
  if (snapWarnings.length > 0) {
    console.warn("Snap warnings (>250m):", snapWarnings);
  }
  console.log(
    `Original GTFS -> rail max snap distance: ${maxSnapDistM.toFixed(1)}m (${maxSnapStation})`
  );

  const updatedStationMap = new Map(stations.map((s) => [s.id, s]));

  for (const line of lines) {
    const lenKm = polylineLengthM(line.shape) / 1000;
    let maxStDist = 0;
    let maxStName = "";
    for (const sid of line.stationIds) {
      const st = updatedStationMap.get(sid);
      const proj = projectPointOntoPolyline(line.shape, st.lng, st.lat);
      if (proj.distM > maxStDist) {
        maxStDist = proj.distM;
        maxStName = `${sid} (${st.name})`;
      }
    }
    console.log(
      `${line.id}: ${line.shape.length} vertices, ${lenKm.toFixed(2)} km, max station-to-shape dist: ${maxStDist.toFixed(2)}m (${maxStName})`
    );
  }

  // Check São Bento <-> Campanhã Fontainhas curve on AV
  const avLine = lines.find((l) => l.id === "AV");
  const saoBento = updatedStationMap.get("cp_94_1008");
  const campanha = updatedStationMap.get("cp_94_2006");
  const genTorres = updatedStationMap.get("cp_94_39172");

  const pSB = projectPointOntoPolyline(avLine.shape, saoBento.lng, saoBento.lat);
  const pCP = projectPointOntoPolyline(avLine.shape, campanha.lng, campanha.lat);
  const pGT = projectPointOntoPolyline(avLine.shape, genTorres.lng, genTorres.lat);

  const sbCpSeg = slicePolylineByProjections(avLine.shape, pSB, pCP);
  const sbCpStraight = haversineMeters(saoBento.lng, saoBento.lat, campanha.lng, campanha.lat);
  const sbCpReal = polylineLengthM(sbCpSeg);
  const sbCpMinLat = Math.min(...sbCpSeg.map((pt) => pt[1]));

  console.log(
    `\nSão Bento <-> Campanhã (AV): ${sbCpSeg.length} pts, real=${sbCpReal.toFixed(0)}m vs straight=${sbCpStraight.toFixed(0)}m (ratio ${(sbCpReal / sbCpStraight).toFixed(2)}x), minLat=${sbCpMinLat.toFixed(6)}`
  );

  // Check Campanhã <-> General Torres Ponte de São João crossing on AV
  const cpGtSeg = slicePolylineByProjections(avLine.shape, pCP, pGT);
  const ponteHits = cpGtSeg.filter(
    ([lng, lat]) => lat >= 41.137 && lat <= 41.142 && lng >= -8.6 && lng <= -8.593
  );
  console.log(
    `Campanhã <-> General Torres (AV): ${cpGtSeg.length} pts, Ponte de São João vertices=${ponteHits.length}`,
    ponteHits.slice(0, 5)
  );
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
