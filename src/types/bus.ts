export type TransitMode = "metro" | "stcp" | "unir" | "cp";

export type BusOperator = "stcp" | "unir";

export type BusDataSource = "live_gps" | "schedule_sim";

export interface BusGroupMeta<G extends string = string> {
  id: G;
  label: string;
  shortLabel: string;
  color: string;
  textColor: string;
  lineIds: string[];
}

export interface BusStop {
  id: string;
  code: string;
  name: string;
  lat: number;
  lng: number;
}

export interface BusStopWithLines extends BusStop {
  lines: string[];
  normName: string;
  normCode: string;
}

export interface BusLine<G extends string = string> {
  id: string;
  groupId: G;
  name: string;
  color: string;
  textColor: string;
  terminals: [string, string];
  headwayMin: number;
  stops: BusStop[];
  stopsInbound?: BusStop[];
  /** GeoJSON coordinate order: [lng, lat] (direction 0 / outbound) */
  shape: [number, number][];
  /** GeoJSON coordinate order: [lng, lat] (direction 1 / inbound) */
  shapeInbound?: [number, number][];
  /** Service operating window in seconds since midnight (end > 86400 crosses midnight) */
  serviceWindowSec?: [number, number];
  /** Exact GTFS outbound departure times (seconds since midnight) */
  departuresOutSec?: number[];
  /** Exact GTFS inbound departure times (seconds since midnight) */
  departuresInSec?: number[];
}

export interface CompactBusLine<G extends string = string> {
  id: string;
  groupId: G;
  name: string;
  color: string;
  textColor: string;
  terminals: [string, string];
  headwayMin: number;
  stopIds: string[];
  stopIdsInbound?: string[];
  shape: [number, number][];
  shapeInbound?: [number, number][];
  serviceWindowSec?: [number, number];
  departuresOutSec?: number[];
  departuresInSec?: number[];
}

export interface CompactBusDataset<G extends string = string> {
  version: 2;
  stops: BusStop[];
  lines: CompactBusLine<G>[];
}

export interface RawLiveBusVehicle {
  id: string;
  fleetId: string;
  lineId: string;
  direction: 0 | 1;
  lat: number;
  lng: number;
  bearing: number;
  speedMs: number;
  observedAt?: string;
}

export interface BusVehiclesApiResponse {
  source: BusDataSource;
  fetchedAt: string;
  vehicles: RawLiveBusVehicle[];
  stale?: boolean;
}

export interface BusVehicle {
  id: string;
  operator: BusOperator;
  fleetId: string;
  lineId: string;
  groupId: string;
  direction: 0 | 1;
  headsign: string;
  lat: number;
  lng: number;
  bearing: number;
  status: "moving" | "stopped";
  fromStopId: string;
  fromStopName: string;
  toStopId: string;
  toStopName: string;
  distanceToNextM: number;
  etaNextSec: number;
  segmentProgress: number;
  routeDistM?: number;
  source: BusDataSource;
  observedAtMs?: number;
  delayMin?: number;
}

export interface BusStopArrival {
  vehicle: BusVehicle;
  distanceM: number;
  etaSec: number;
  etaLabel: string;
  isLive: boolean;
  delayMin?: number;
}
