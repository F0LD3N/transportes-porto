import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSegment,
  haversineMeters,
  projectPointOntoPolyline,
  simplifyPolylineDP,
} from "@/lib/geo";
import {
  getPortoTimeInfo,
  isInServiceWindow,
  isMetroServiceOpen,
} from "@/lib/time";
import { createBusNetwork } from "@/lib/bus-engine";
import {
  computeActiveTrains,
  getUpcomingDepartures,
} from "@/lib/metro-engine";
import { parseFiwareEntities } from "@/lib/fiware-parser";
import { parseUnirGtfsRt } from "@/lib/gtfs-rt-parser";
import type { CompactBusDataset } from "@/types/bus";
import { classifyUnirLot } from "../scripts/parse-unir-gtfs.mjs";

describe("geo utilities", () => {
  it("computes accurate haversine distance across Porto center", () => {
    // Trindade to Bolhão (~560m)
    const d = haversineMeters(-8.6109, 41.1523, -8.6054, 41.1496);
    assert.ok(d > 500 && d < 620, `expected ~560m, got ${d}`);
  });

  it("projects an off-track point orthogonally onto a polyline", () => {
    const seg = buildSegment([
      [-8.62, 41.15],
      [-8.61, 41.15],
    ]);
    const proj = projectPointOntoPolyline(seg, -8.615, 41.1504);
    assert.ok(proj.distM > seg.totalDist * 0.48 && proj.distM < seg.totalDist * 0.52);
    assert.ok(proj.crossTrackM > 35 && proj.crossTrackM < 55);
    assert.ok(proj.bearing > 85 && proj.bearing < 95);
  });

  it("simplifies collinear points with Douglas-Peucker while preserving corners", () => {
    const line: [number, number][] = [
      [-8.62, 41.15],
      [-8.617, 41.15],
      [-8.614, 41.15],
      [-8.61, 41.15],
      [-8.61, 41.155],
    ];
    const simplified = simplifyPolylineDP(line, 3.5);
    assert.equal(simplified.length, 3);
    assert.deepEqual(simplified[0], [-8.62, 41.15]);
    assert.deepEqual(simplified[1], [-8.61, 41.15]);
    assert.deepEqual(simplified[2], [-8.61, 41.155]);
  });
});

describe("time utilities (Europe/Lisbon)", () => {
  it("resolves winter UTC time to Lisbon time correctly", () => {
    // 2026-12-29 is UTC+0 in Lisbon
    const info = getPortoTimeInfo(new Date("2026-12-29T10:15:30Z"));
    assert.equal(info.hour, 10);
    assert.equal(info.minute, 15);
    assert.equal(info.dayType, "weekday");
  });

  it("handles summer BST (UTC+1) in Europe/Lisbon", () => {
    const info = getPortoTimeInfo(new Date("2026-07-04T22:30:00Z"));
    assert.equal(info.hour, 23);
    assert.equal(info.minute, 30);
    assert.equal(info.dayType, "saturday");
  });

  it("evaluates service windows crossing midnight", () => {
    // Daytime 05:30–01:00
    assert.equal(isInServiceWindow(0.5 * 3600, 19800, 90000), true);
    assert.equal(isInServiceWindow(3 * 3600, 19800, 90000), false);
    assert.equal(isInServiceWindow(12 * 3600, 19800, 90000), true);
    // Madrugada 00:30–05:45
    assert.equal(isInServiceWindow(2 * 3600, 1800, 20700), true);
    assert.equal(isInServiceWindow(14 * 3600, 1800, 20700), false);
  });

  it("reports Metro operating hours", () => {
    assert.equal(isMetroServiceOpen(3 * 3600 + 1800), false);
    assert.equal(isMetroServiceOpen(9 * 3600), true);
    assert.equal(isMetroServiceOpen(0.5 * 3600), true);
  });
});

describe("bus-engine (compact v2, snapping, directional ETAs)", () => {
  const sampleDataset: CompactBusDataset<"lote1"> = {
    version: 2,
    stops: [
      { id: "s1", code: "A1", name: "Origem", lat: 41.15, lng: -8.62 },
      { id: "s2", code: "A2", name: "Meio", lat: 41.15, lng: -8.61 },
      { id: "s3", code: "A3", name: "Destino", lat: 41.15, lng: -8.6 },
      { id: "s1b", code: "B1", name: "Destino Volta", lat: 41.1502, lng: -8.6 },
      { id: "s2b", code: "B2", name: "Meio Volta", lat: 41.1502, lng: -8.61 },
      { id: "s3b", code: "B3", name: "Origem Volta", lat: 41.1502, lng: -8.62 },
    ],
    lines: [
      {
        id: "5001",
        groupId: "lote1",
        name: "Origem – Destino",
        color: "#009B77",
        textColor: "#FFFFFF",
        terminals: ["Origem", "Destino"],
        headwayMin: 20,
        stopIds: ["s1", "s2", "s3"],
        stopIdsInbound: ["s1b", "s2b", "s3b"],
        shape: [
          [-8.62, 41.15],
          [-8.61, 41.15],
          [-8.6, 41.15],
        ],
        shapeInbound: [
          [-8.6, 41.1502],
          [-8.61, 41.1502],
          [-8.62, 41.1502],
        ],
        departuresOutSec: [8 * 3600],
        departuresInSec: [8 * 3600],
      },
    ],
  };

  it("returns empty array when visibleLines is empty", () => {
    const net = createBusNetwork("unir", sampleDataset);
    assert.deepEqual(net.computeSimulatedVehicles(8 * 3600 + 60, new Set()), []);
    assert.deepEqual(
      net.mapLiveVehicles(
        [
          {
            id: "v1",
            fleetId: "F1",
            lineId: "5001",
            direction: 0,
            lat: 41.15,
            lng: -8.615,
            bearing: 90,
            speedMs: 6,
          },
        ],
        new Set()
      ),
      []
    );
  });

  it("snaps live GPS vehicles onto polyline and computes true segmentProgress", () => {
    const net = createBusNetwork("stcp", sampleDataset);
    const mapped = net.mapLiveVehicles(
      [
        {
          id: "bus-1",
          fleetId: "1001",
          lineId: "5001",
          direction: 0,
          lat: 41.1501,
          lng: -8.615,
          bearing: 90,
          speedMs: 6,
        },
      ],
      new Set(["5001"]),
      0
    );
    assert.equal(mapped.length, 1);
    assert.equal(mapped[0].fromStopId, "s1");
    assert.equal(mapped[0].toStopId, "s2");
    assert.ok(
      mapped[0].segmentProgress > 0.45 && mapped[0].segmentProgress < 0.55,
      `expected ~0.5 progress, got ${mapped[0].segmentProgress}`
    );
  });

  it("filters out opposite-direction buses and buses that already passed the stop", () => {
    const net = createBusNetwork("stcp", sampleDataset);
    const approaching = net.mapLiveVehicles(
      [
        {
          id: "approaching",
          fleetId: "1",
          lineId: "5001",
          direction: 0,
          lat: 41.15,
          lng: -8.616,
          bearing: 90,
          speedMs: 6,
        },
        {
          id: "passed",
          fleetId: "2",
          lineId: "5001",
          direction: 0,
          lat: 41.15,
          lng: -8.606,
          bearing: 90,
          speedMs: 6,
        },
        {
          id: "opposite",
          fleetId: "3",
          lineId: "5001",
          direction: 1,
          lat: 41.1502,
          lng: -8.608,
          bearing: 270,
          speedMs: 6,
        },
      ],
      new Set(["5001"]),
      0
    );

    const stopS2 = net.stopMap.get("s2")!;
    const arrivals = net.computeStopArrivals(stopS2, approaching);
    assert.equal(arrivals.length, 1);
    assert.equal(arrivals[0].vehicle.id, "approaching");
  });

  it("simulates UNIR buses strictly from departuresOutSec", () => {
    const net = createBusNetwork("unir", sampleDataset);
    assert.equal(net.computeSimulatedVehicles(7 * 3600, new Set(["5001"])).length, 0);
    const active = net.computeSimulatedVehicles(8 * 3600 + 60, new Set(["5001"]));
    assert.ok(active.length > 0);
    assert.equal(active[0].operator, "unir");
  });
});

describe("metro-engine", () => {
  it("has zero active trains during overnight closure (03:30) and active trains at 09:00", () => {
    assert.equal(computeActiveTrains(3 * 3600 + 1800, undefined, "weekday").length, 0);
    const morning = computeActiveTrains(9 * 3600, undefined, "weekday");
    assert.ok(morning.length > 0);
    const deps = getUpcomingDepartures("trindade", 9 * 3600, undefined, 2, "weekday");
    assert.ok(deps.length > 0);
  });
});

describe("parseFiwareEntities", () => {
  it("parses valid Porto STCP entities and drops stale or out-of-bounds entries", () => {
    const now = Date.parse("2026-12-29T12:00:00Z");
    const parsed = parseFiwareEntities(
      [
        {
          id: "ok-1",
          location: { value: { coordinates: [-8.61, 41.15] } },
          annotations: { value: ["stcp:route:205", "stcp:sentido:1"] },
          bearing: { value: -10 },
          speed: { value: 7.5 },
          fleetVehicleId: { value: "4012" },
          observationDateTime: { value: "2026-12-29T11:58:00Z" },
        },
        {
          id: "stale",
          location: { value: { coordinates: [-8.61, 41.15] } },
          annotations: { value: ["stcp:route:205"] },
          observationDateTime: { value: "2026-12-29T10:00:00Z" },
        },
        {
          id: "out-of-bounds",
          location: { value: { coordinates: [-9.14, 38.72] } },
          annotations: { value: ["stcp:route:205"] },
          observationDateTime: { value: "2026-12-29T11:59:00Z" },
        },
      ],
      now
    );

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].lineId, "205");
    assert.equal(parsed[0].direction, 1);
    assert.equal(parsed[0].bearing, 350);
    assert.equal(parsed[0].fleetId, "4012");
  });
});

describe("classifyUnirLot", () => {
  it("classifies all 5 official UNIR AMP lots by number range and agency hints", () => {
    assert.equal(classifyUnirLot({ shortName: "5001" }), "lote1");
    assert.equal(classifyUnirLot({ shortName: "6017" }), "lote1");
    assert.equal(classifyUnirLot({ shortName: "6601" }), "lote2");
    assert.equal(classifyUnirLot({ shortName: "7007" }), "lote2");
    assert.equal(classifyUnirLot({ shortName: "8035" }), "lote2");
    assert.equal(classifyUnirLot({ shortName: "3001" }), "lote3");
    assert.equal(classifyUnirLot({ shortName: "9001" }), "lote4");
    assert.equal(classifyUnirLot({ shortName: "1004" }), "lote5");
    assert.equal(classifyUnirLot({ shortName: "2026" }), "lote5");
    assert.equal(classifyUnirLot({ shortName: "99X", agencyName: "VianorBus" }), "lote1");
    assert.equal(classifyUnirLot({ shortName: "12X", routeId: "UT4_12X" }), "lote4");
  });
});

describe("parseUnirGtfsRt", () => {
  const encodeVarint = (val: bigint): number[] => {
    const out: number[] = [];
    const B80 = BigInt(0x80);
    const B7F = BigInt(0x7f);
    const B7 = BigInt(7);
    let v = val;
    while (v >= B80) {
      out.push(Number((v & B7F) | B80));
      v >>= B7;
    }
    out.push(Number(v));
    return out;
  };
  const fieldVarint = (num: number, val: bigint | number): number[] => [
    ...encodeVarint(BigInt((num << 3) | 0)),
    ...encodeVarint(BigInt(val)),
  ];
  const fieldBytes = (num: number, payload: number[]): number[] => [
    ...encodeVarint(BigInt((num << 3) | 2)),
    ...encodeVarint(BigInt(payload.length)),
    ...payload,
  ];
  const fieldString = (num: number, s: string): number[] =>
    fieldBytes(num, [...new TextEncoder().encode(s)]);
  const fieldFloat = (num: number, val: number): number[] => {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setFloat32(0, val, true);
    return [...encodeVarint(BigInt((num << 3) | 5)), ...new Uint8Array(buf)];
  };

  it("decodes live UNIR GTFS-RT entities with 64-bit timestamps and km/h speed conversion, dropping stale entries", () => {
    const liveTs = 1798582811;
    const nowMs = (liveTs + 15) * 1000;
    const staleTs = liveTs - 600;

    const buildEntity = (
      id: string,
      routeId: string,
      dir: number,
      lat: number,
      lng: number,
      speedKmh: number,
      ts: number,
      vehId: string
    ): number[] => {
      const trip = [
        ...fieldString(1, `[6SZUY][KJTOU]A-U:5011:0:2:2125`),
        ...fieldString(5, routeId),
        ...fieldVarint(6, dir),
      ];
      const pos = [
        ...fieldFloat(1, lat),
        ...fieldFloat(2, lng),
        ...fieldFloat(5, speedKmh),
      ];
      const desc = fieldString(1, vehId);
      const veh = [
        ...fieldBytes(1, trip),
        ...fieldBytes(2, pos),
        ...fieldVarint(5, ts),
        ...fieldBytes(8, desc),
      ];
      return fieldBytes(2, [...fieldString(1, id), ...fieldBytes(4, veh)]);
    };

    const bytes = new Uint8Array([
      ...buildEntity(
        "KJTOU:live1",
        "[KJTOU]ln:5011:0",
        1,
        41.1873,
        -8.4948,
        54.0,
        liveTs,
        "[KJTOU]1-516"
      ),
      ...buildEntity(
        "KJTOU:stale1",
        "[KJTOU]ln:5012:0",
        0,
        41.1873,
        -8.4948,
        36.0,
        staleTs,
        "[KJTOU]1-999"
      ),
      ...buildEntity(
        "KJTOU:oob1",
        "[KJTOU]ln:5013:0",
        0,
        38.72,
        -9.14,
        36.0,
        liveTs,
        "[KJTOU]1-888"
      ),
    ]);

    const parsed = parseUnirGtfsRt(bytes, nowMs);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].id, "unir_[KJTOU]1-516");
    assert.equal(parsed[0].fleetId, "1-516");
    assert.equal(parsed[0].lineId, "5011");
    assert.equal(parsed[0].direction, 1);
    assert.ok(Math.abs(parsed[0].speedMs - 15) < 0.01);
    assert.ok(Math.abs(parsed[0].lat - 41.1873) < 0.001);
    assert.ok(Math.abs(parsed[0].lng - -8.4948) < 0.001);
    assert.equal(parsed[0].observedAt, new Date(liveTs * 1000).toISOString());
  });
});
