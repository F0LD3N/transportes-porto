export type TransitMode = "metro" | "stcp";

export type StcpDataSource = "live_gps" | "schedule_sim";

export interface StcpStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface StcpStopWithLines extends StcpStop {
  lines: string[];
}

export interface StcpLine {
  id: string;
  name: string;
  color: string;
  terminals: [string, string];
  headwayMin: number;
  stops: StcpStop[];
  /** GeoJSON coordinate order: [lng, lat] */
  shape: [number, number][];
}

export interface RawLiveStcpVehicle {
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

export interface StcpVehiclesApiResponse {
  source: StcpDataSource;
  fetchedAt: string;
  vehicles: RawLiveStcpVehicle[];
}

export interface StcpVehicle {
  id: string;
  fleetId: string;
  lineId: string;
  direction: 0 | 1;
  headsign: string;
  lat: number;
  lng: number;
  bearing: number;
  status: "moving" | "stopped";
  fromStopName: string;
  toStopName: string;
  distanceToNextM: number;
  etaNextSec: number;
  segmentProgress: number;
  source: StcpDataSource;
}

export const DEFAULT_ACTIVE_STCP_LINES = ["200", "205", "500", "900"] as const;
