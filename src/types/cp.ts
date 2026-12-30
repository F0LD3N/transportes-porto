export type CpLineId = "AV" | "BR" | "GU" | "MA";

export const ALL_CP_LINE_IDS: readonly CpLineId[] = ["AV", "BR", "GU", "MA"];

export interface CpStation {
  id: string;
  name: string;
  lat: number;
  lng: number;
  lines: CpLineId[];
  isHub: boolean;
}

export interface CpLine {
  id: CpLineId;
  name: string;
  shortName: string;
  color: string;
  textColor: string;
  terminals: [string, string];
  stationIds: string[];
  /** GeoJSON coordinate order: [lng, lat] */
  shape: [number, number][];
}

export interface CpRoutePattern {
  patternId: string;
  lineId: CpLineId;
  direction: 0 | 1;
  serviceType?: "weekday" | "saturday" | "sunday" | "all";
  headsign: string;
  stationIds: string[];
  arrivalOffsetsSec: number[];
  dwellSec: number[];
  departuresSec: number[];
}

export interface ActiveCpTrain {
  tripId: string;
  lineId: CpLineId;
  direction: 0 | 1;
  headsign: string;
  lat: number;
  lng: number;
  bearing: number;
  status: "moving" | "stopped";
  fromStationId: string;
  fromStationName: string;
  toStationId: string;
  toStationName: string;
  segmentProgress: number;
  etaNextSec: number;
  distanceToNextM: number;
}

export interface CpUpcomingDeparture {
  tripId: string;
  lineId: CpLineId;
  direction: 0 | 1;
  headsign: string;
  etaSec: number;
  status: "at_station" | "arriving" | "scheduled";
  scheduledSec?: number;
  scheduledClock?: string;
  delayMin?: number;
  cancelled?: boolean;
}

export interface CpLiveDepartureStatus {
  trainNumber: string;
  scheduledTime: string;
  scheduledSec: number;
  destination: string;
  service: string;
  delayMin: number;
  cancelled: boolean;
  rawStatus: string;
}

export interface CpStationLiveResponse {
  stationId: string;
  ipCode: string | null;
  source: "ip_live" | "schedule";
  items: CpLiveDepartureStatus[];
  fetchedAt: string;
}
