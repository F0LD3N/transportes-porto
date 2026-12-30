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
  lineMap,
  stationMap,
} from "@/lib/metro-engine";
import {
  computeActiveCpTrains,
  cpLineMap,
  cpLines,
  cpStationMap,
} from "@/lib/cp-engine";
import { getStcpFleetInfo } from "@/lib/stcp-fleet";
import {
  buildPlannedJourneyGeoJson,
  getCpPlannerStop,
  getMetroPlannerStop,
  planJourney,
  resolvePlannerStopByKey,
} from "@/lib/route-planner";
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

  it("serves Estádio do Dragão <-> Aeroporto on Line E (full + short patterns)", () => {
    const lineE = lineMap.get("E")!;
    assert.deepEqual(lineE.terminals, ["Estádio do Dragão", "Aeroporto"]);
    assert.equal(lineE.stationIds.length, 21);
    assert.ok(stationMap.get("estadio_dragao")!.lines.includes("E"));
    assert.ok(stationMap.get("campanha")!.lines.includes("E"));
    const depsDragao = getUpcomingDepartures("estadio_dragao", 10 * 3600, undefined, 2, "weekday");
    assert.ok(
      depsDragao.some((d) => d.lineId === "E" && d.headsign === "Aeroporto"),
      "expected Line E departures to Aeroporto from Estádio do Dragão"
    );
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

describe("official Metro GTFS coordinates & curves", () => {
  it("places Line F east stations curving south from Baguim to Fânzeres and Line D Gaia stations accurately", async () => {
    const { stationMap, lineMap } = await import("@/lib/metro-engine");
    const baguim = stationMap.get("baguim")!;
    const carreira = stationMap.get("carreira")!;
    const vendaNova = stationMap.get("venda_nova")!;
    const fanzeres = stationMap.get("fanzeres")!;
    assert.ok(baguim && carreira && vendaNova && fanzeres);
    // Curves southward after Baguim
    assert.ok(carreira.lat < baguim.lat);
    assert.ok(vendaNova.lat < carreira.lat);
    assert.ok(fanzeres.lat < vendaNova.lat);
    // Official GTFS longitude (not displaced east toward Valongo)
    assert.ok(fanzeres.lng < -8.53 && fanzeres.lng > -8.56);

    const hss = stationMap.get("hospital_santos_silva")!;
    const vilaEste = stationMap.get("vila_este")!;
    assert.ok(hss && vilaEste);
    assert.ok(vilaEste.lat < 41.102 && vilaEste.lat > 41.095);
    assert.ok(hss.lat < 41.11 && hss.lat > 41.102);

    // Smooth shapes contain interpolated points beyond raw station count
    const lineF = lineMap.get("F")!;
    assert.ok(lineF.shape.length > lineF.stationIds.length * 4);
  });
});

describe("monotonic snap-to-route & 59 min arrivals", () => {
  it("prevents small backward GPS jitter from pulling a bus backward", () => {
    const dataset: CompactBusDataset<"lote1"> = {
      version: 2,
      stops: [
        { id: "s1", code: "A1", name: "Origem", lat: 41.15, lng: -8.62 },
        { id: "s2", code: "A2", name: "Destino", lat: 41.15, lng: -8.6 },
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
          stopIds: ["s1", "s2"],
          shape: [
            [-8.62, 41.15],
            [-8.61, 41.15],
            [-8.6, 41.15],
          ],
          departuresOutSec: [8 * 3600],
        },
      ],
    };
    const net = createBusNetwork("stcp", dataset);
    const first = net.mapLiveVehicles(
      [
        {
          id: "v1",
          fleetId: "1",
          lineId: "5001",
          direction: 0,
          lat: 41.15,
          lng: -8.61,
          bearing: 90,
          speedMs: 5,
        },
      ],
      new Set(["5001"]),
      0
    )[0];
    const prev = new Map([
      [
        "v1",
        {
          lat: first.lat,
          lng: first.lng,
          routeDistM: first.routeDistM,
          direction: first.direction,
          lineId: first.lineId,
        },
      ],
    ]);
    // 25m backward GPS jitter
    const jittered = net.mapLiveVehicles(
      [
        {
          id: "v1",
          fleetId: "1",
          lineId: "5001",
          direction: 0,
          lat: 41.15,
          lng: -8.6103,
          bearing: 90,
          speedMs: 5,
        },
      ],
      new Set(["5001"]),
      0,
      prev
    )[0];
    assert.ok((jittered.routeDistM ?? 0) >= (first.routeDistM ?? 0));
  });

  it("caps Metro upcoming departures at 59 minutes", () => {
    const deps = getUpcomingDepartures("trindade", 9 * 3600, undefined, 20, "weekday");
    assert.ok(deps.length > 0);
    assert.ok(deps.every((d) => d.etaSec <= 59 * 60));
  });
});

describe("CP Urbanos do Porto engine", () => {
  it("loads all 4 Urbanos lines with official GTFS stations, active trains, and 59-min departures", async () => {
    const {
      cpLines,
      cpStations,
      computeActiveCpTrains,
      getCpUpcomingDepartures,
    } = await import("@/lib/cp-engine");
    assert.deepEqual(
      cpLines.map((l) => l.id).sort(),
      ["AV", "BR", "GU", "MA"]
    );
    assert.ok(cpStations.length > 60);
    for (const l of cpLines) {
      assert.ok(l.shape.length > l.stationIds.length * 4);
    }

    const active = computeActiveCpTrains(9 * 3600, undefined, "weekday");
    assert.ok(active.length > 0, "expected active CP trains at 09:00 weekday");

    const saoBentoDeps = getCpUpcomingDepartures(
      "cp_94_1008",
      9 * 3600,
      undefined,
      20,
      "weekday"
    );
    assert.ok(saoBentoDeps.length > 0, "expected upcoming departures from Porto São Bento");
    assert.ok(saoBentoDeps.every((d) => d.etaSec <= 59 * 60));
  });
});

describe("CP IP delay parser & STCP/UNIR GPS vs GTFS delay detection", () => {
  it("maps CP GTFS station IDs to IP 7-digit codes and parses observations", async () => {
    const {
      cpStationIdToIpCode,
      parseIpObservations,
      parseIpDeparturesPayload,
    } = await import("@/lib/cp-ip");
    assert.equal(cpStationIdToIpCode("cp_94_1008"), "9401008");
    assert.equal(cpStationIdToIpCode("cp_94_38000"), "9438000");
    assert.equal(cpStationIdToIpCode("invalid"), null);

    assert.deepEqual(parseIpObservations("Circula com atraso de 5 min."), {
      delayMin: 5,
      cancelled: false,
    });
    assert.deepEqual(parseIpObservations("SUPRIMIDO"), {
      delayMin: 0,
      cancelled: true,
    });

    const items = parseIpDeparturesPayload({
      response: [
        {
          TipoMovimento: 2,
          NodesComboioTabelsPartidasChegadas: [
            {
              NComboio1: "15201",
              DataHoraPartidaChegada_PL: "14:25",
              NomeEstacaoDestino: "AVEIRO",
              Observacoes: "Circula com atraso de 7 min.",
              TipoServico: "URBANO",
            },
          ],
        },
      ],
    });
    assert.equal(items.length, 1);
    assert.equal(items[0].delayMin, 7);
    assert.equal(items[0].cancelled, false);
  });

  it("detects ≥ 3 min GPS vs GTFS delays and ignores smaller noise", () => {
    const dataset: CompactBusDataset<"lote1"> = {
      version: 2,
      stops: [
        { id: "s1", code: "A1", name: "Origem", lat: 41.15, lng: -8.62 },
        { id: "s2", code: "A2", name: "Destino", lat: 41.15, lng: -8.6 },
      ],
      lines: [
        {
          id: "205",
          groupId: "lote1",
          name: "Origem – Destino",
          color: "#0072CE",
          textColor: "#FFFFFF",
          terminals: ["Origem", "Destino"],
          headwayMin: 30,
          stopIds: ["s1", "s2"],
          shape: [
            [-8.62, 41.15],
            [-8.6, 41.15],
          ],
          departuresOutSec: [8 * 3600],
        },
      ],
    };
    const net = createBusNetwork("stcp", dataset);
    // Bus is right next to s2 (0m left) 5 min after scheduled arrival at s2
    const dir = net.getDirection("205", 0)!;
    const schedArrS2 = 8 * 3600 + dir.arrivalOffsetsSec[1];

    const lateVeh = net.mapLiveVehicles(
      [
        {
          id: "b1",
          fleetId: "1",
          lineId: "205",
          direction: 0,
          lat: 41.15,
          lng: -8.6001,
          bearing: 90,
          speedMs: 5,
        },
      ],
      new Set(["205"]),
      0,
      undefined,
      schedArrS2 + 5 * 60
    )[0];
    assert.ok(lateVeh.delayMin !== undefined && lateVeh.delayMin >= 4);

    const onTimeVeh = net.mapLiveVehicles(
      [
        {
          id: "b2",
          fleetId: "2",
          lineId: "205",
          direction: 0,
          lat: 41.15,
          lng: -8.6001,
          bearing: 90,
          speedMs: 5,
        },
      ],
      new Set(["205"]),
      0,
      undefined,
      schedArrS2 + 60
    )[0];
    assert.equal(onTimeVeh.delayMin, undefined);
  });

  it("compensates stale observedAt GPS latency for moving buses without moving stopped buses", () => {
    const dataset: CompactBusDataset<"lote1"> = {
      version: 2,
      stops: [
        { id: "s1", code: "A1", name: "Origem", lat: 41.15, lng: -8.62 },
        { id: "s2", code: "A2", name: "Destino", lat: 41.15, lng: -8.6 },
      ],
      lines: [
        {
          id: "200",
          groupId: "lote1",
          name: "Origem – Destino",
          color: "#0072CE",
          textColor: "#FFFFFF",
          terminals: ["Origem", "Destino"],
          headwayMin: 20,
          stopIds: ["s1", "s2"],
          shape: [
            [-8.62, 41.15],
            [-8.6, 41.15],
          ],
          departuresOutSec: [8 * 3600],
        },
      ],
    };
    const net = createBusNetwork("stcp", dataset);
    const nowWallMs = Date.parse("2026-12-30T22:32:00Z");
    const observed20sAgo = new Date(nowWallMs - 20_000).toISOString();

    const [moving] = net.mapLiveVehicles(
      [
        {
          id: "m1",
          fleetId: "1",
          lineId: "200",
          direction: 0,
          lat: 41.15,
          lng: -8.615,
          bearing: 90,
          speedMs: 10,
          observedAt: observed20sAgo,
        },
      ],
      new Set(["200"]),
      0,
      undefined,
      undefined,
      nowWallMs
    );
    const [baseline] = net.mapLiveVehicles(
      [
        {
          id: "m1",
          fleetId: "1",
          lineId: "200",
          direction: 0,
          lat: 41.15,
          lng: -8.615,
          bearing: 90,
          speedMs: 10,
          observedAt: new Date(nowWallMs).toISOString(),
        },
      ],
      new Set(["200"]),
      0,
      undefined,
      undefined,
      nowWallMs
    );
    const advM = haversineMeters(baseline.lng, baseline.lat, moving.lng, moving.lat);
    assert.ok(advM > 120 && advM <= 220, `expected damped compensation ~144m, got ${advM.toFixed(1)}m`);

    const [stopped] = net.mapLiveVehicles(
      [
        {
          id: "s1",
          fleetId: "2",
          lineId: "200",
          direction: 0,
          lat: 41.15,
          lng: -8.615,
          bearing: 90,
          speedMs: 0,
          observedAt: observed20sAgo,
        },
      ],
      new Set(["200"]),
      0,
      undefined,
      undefined,
      nowWallMs
    );
    const stoppedShiftM = haversineMeters(-8.615, 41.15, stopped.lng, stopped.lat);
    assert.ok(stoppedShiftM < 1, `expected stopped bus not to drift, got ${stoppedShiftM.toFixed(2)}m`);
  });
});

describe("CP real railway geometry & engine", () => {
  it("contains all 4 Urbanos do Porto lines with dense OSM railway shapes", () => {
    for (const id of ["AV", "BR", "GU", "MA"] as const) {
      const line = cpLineMap.get(id);
      assert.ok(line, `missing CP line ${id}`);
      assert.ok(line.shape.length > 100, `expected >100 pts on ${id}, got ${line.shape.length}`);
    }
    assert.equal(cpLines.length, 4);
  });

  it("routes São Bento <-> Campanhã along the southern Fontainhas curve", () => {
    const av = cpLineMap.get("AV")!;
    const sb = cpStationMap.get("cp_94_1008")!;
    const cp = cpStationMap.get("cp_94_2006")!;
    const sbIdx = av.shape.findIndex(
      ([lng, lat]) => haversineMeters(lng, lat, sb.lng, sb.lat) < 2
    );
    const cpIdx = av.shape.findIndex(
      ([lng, lat]) => haversineMeters(lng, lat, cp.lng, cp.lat) < 2
    );
    assert.ok(sbIdx >= 0 && cpIdx > sbIdx, "expected ordered São Bento -> Campanhã vertices");

    const seg = av.shape.slice(sbIdx, cpIdx + 1);
    const segBuilt = buildSegment(seg);
    const straightM = haversineMeters(sb.lng, sb.lat, cp.lng, cp.lat);
    assert.ok(
      segBuilt.totalDist > straightM * 1.15,
      `expected curved tunnel length > 1.15x straight (${segBuilt.totalDist.toFixed(0)}m vs ${straightM.toFixed(0)}m)`
    );
    assert.ok(
      seg.some(([, lat]) => lat < 41.1435),
      "expected São Bento <-> Campanhã shape to dip south along Fontainhas (lat < 41.1435)"
    );
  });

  it("crosses the Douro via Ponte de São João between Campanhã and General Torres", () => {
    const av = cpLineMap.get("AV")!;
    const cp = cpStationMap.get("cp_94_2006")!;
    const gt = cpStationMap.get("cp_94_39172")!;
    const cpIdx = av.shape.findIndex(
      ([lng, lat]) => haversineMeters(lng, lat, cp.lng, cp.lat) < 2
    );
    const gtIdx = av.shape.findIndex(
      ([lng, lat]) => haversineMeters(lng, lat, gt.lng, gt.lat) < 2
    );
    assert.ok(cpIdx >= 0 && gtIdx > cpIdx, "expected ordered Campanhã -> General Torres vertices");

    const seg = av.shape.slice(cpIdx, gtIdx + 1);
    assert.ok(
      seg.some(
        ([lng, lat]) => lat >= 41.137 && lat <= 41.142 && lng >= -8.6 && lng <= -8.593
      ),
      "expected Campanhã <-> General Torres segment to cross Ponte de São João"
    );
  });

  it("keeps every CP station within 15m of its line shape", () => {
    for (const line of cpLines) {
      const seg = buildSegment(line.shape);
      for (const sid of line.stationIds) {
        const st = cpStationMap.get(sid);
        assert.ok(st, `missing station ${sid}`);
        const proj = projectPointOntoPolyline(seg, st.lng, st.lat);
        assert.ok(
          proj.crossTrackM < 15,
          `expected ${line.id} ${sid} (${st.name}) < 15m from shape, got ${proj.crossTrackM.toFixed(2)}m`
        );
      }
    }
  });

  it("computes active CP trains with finite coordinates and bearings on the new shapes", () => {
    const active = computeActiveCpTrains(9 * 3600, undefined, "weekday");
    assert.ok(active.length > 0, "expected active CP trains at 09:00 weekday");
    for (const train of active) {
      assert.ok(Number.isFinite(train.lat), `invalid lat on ${train.tripId}`);
      assert.ok(Number.isFinite(train.lng), `invalid lng on ${train.tripId}`);
      assert.ok(Number.isFinite(train.bearing), `invalid bearing on ${train.tripId}`);
    }
  });
});

describe("STCP fleet identification & intermodal route planner", () => {
  it("maps verified STCP 4-digit fleet series and returns null for unknown IDs", () => {
    assert.equal(getStcpFleetInfo("3541")?.fuel, "GNC");
    assert.equal(getStcpFleetInfo("3541")?.model, "MAN / Caetano City Gold");
    assert.equal(getStcpFleetInfo("1375")?.fuel, "Elétrico");
    assert.equal(getStcpFleetInfo("1375")?.model, "Zhongtong N12");
    assert.equal(getStcpFleetInfo("1305")?.model, "Caetano e.City Gold");
    assert.equal(getStcpFleetInfo("1110")?.articulated, true);
    assert.equal(getStcpFleetInfo("1205")?.articulated, true);
    assert.equal(getStcpFleetInfo("9999"), null);
    assert.equal(getStcpFleetInfo("abc"), null);
  });

  it("plans direct Metro, 1-transfer Metro, and intermodal Metro -> CP journeys", () => {
    // 1. Direct Metro: Trindade -> Aeroporto
    const direct = planJourney(
      getMetroPlannerStop("trindade")!,
      getMetroPlannerStop("aeroporto")!,
      null,
      null
    );
    assert.ok(direct.length > 0, "expected direct Trindade -> Aeroporto journey");
    assert.equal(direct[0].transfers, 0);
    assert.equal(direct[0].legs[0].lineId, "E");

    // 2. 1-transfer Metro: São Bento -> Aeroporto (via Trindade)
    const xfer = planJourney(
      getMetroPlannerStop("sao_bento")!,
      getMetroPlannerStop("aeroporto")!,
      null,
      null
    );
    assert.ok(xfer.length > 0, "expected São Bento -> Aeroporto journey");
    assert.equal(xfer[0].transfers, 1);
    assert.equal(xfer[0].legs[0].lineId, "D");
    assert.equal(xfer[0].legs[1].lineId, "E");

    // 3. Intermodal Metro -> CP: Bolhão -> Aveiro (via Campanhã)
    const intermodal = planJourney(
      getMetroPlannerStop("bolhao")!,
      getCpPlannerStop("cp_94_38000")!,
      null,
      null
    );
    assert.ok(intermodal.length > 0, "expected Bolhão -> Aveiro intermodal journey");
    assert.equal(intermodal[0].transfers, 1);
    assert.equal(intermodal[0].legs[0].mode, "metro");
    assert.equal(intermodal[0].legs[1].mode, "cp");
    assert.equal(intermodal[0].legs[1].lineId, "AV");

    const geo = buildPlannedJourneyGeoJson(intermodal[0]);
    const transitFeatures = geo.linesGeoJson.features.filter(
      (f) => f.properties?.kind === "transit"
    );
    assert.equal(transitFeatures.length, 2, "expected 2 transit leg polylines");
    assert.ok(
      transitFeatures.every((f) => f.geometry.coordinates.length >= 2),
      "expected real multi-vertex coordinates for both legs"
    );
    const pointKinds = geo.pointsGeoJson.features.map((f) => f.properties?.kind);
    assert.ok(pointKinds.includes("origin"));
    assert.ok(pointKinds.includes("transfer"));
    assert.ok(pointKinds.includes("destination"));
    assert.ok(geo.bounds !== null, "expected valid journey bounds");

    // Verify real departure/arrival clock estimation and key resolution
    const timed = planJourney(
      getMetroPlannerStop("trindade")!,
      getMetroPlannerStop("aeroporto")!,
      null,
      null,
      10 * 3600
    );
    assert.ok(timed[0].nextDepartureClock, "expected nextDepartureClock");
    assert.ok(timed[0].estimatedArrivalClock, "expected estimatedArrivalClock");
    assert.equal(typeof timed[0].nextDepartureSec, "number");

    assert.equal(resolvePlannerStopByKey("metro:trindade", null, null)?.name, "Trindade");
    assert.equal(resolvePlannerStopByKey("cp:cp_94_38000", null, null)?.name, "Aveiro");
  });
});
