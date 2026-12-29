export type LineId = "A" | "B" | "C" | "D" | "E" | "F";

export const ALL_LINE_IDS: LineId[] = ["A", "B", "C", "D", "E", "F"];

export interface Station {
  id: string;
  name: string;
  lat: number;
  lng: number;
  lines: LineId[];
  municipality?: string;
  isHub?: boolean;
}

export interface MetroLine {
  id: LineId;
  name: string;
  shortName: string;
  color: string;
  textColor: string;
  terminals: [string, string];
  stationIds: string[];
  /** GeoJSON coordinate order: [lng, lat] */
  shape: [number, number][];
}

export interface RoutePattern {
  patternId: string;
  lineId: LineId;
  direction: 0 | 1;
  headsign: string;
  stationIds: string[];
  arrivalOffsetsSec: number[];
  dwellSec: number[];
  departuresSec: number[];
  serviceType?: "all" | "weekday" | "saturday" | "sunday";
}

export interface ActiveTrain {
  tripId: string;
  lineId: LineId;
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

export interface UpcomingDeparture {
  tripId: string;
  lineId: LineId;
  direction: 0 | 1;
  headsign: string;
  etaSec: number;
  status: "at_station" | "arriving" | "scheduled";
}

export interface UserLocation {
  lat: number;
  lng: number;
  accuracyM: number;
}

export interface FlyToRequest {
  lng: number;
  lat: number;
  zoom?: number;
  pitch?: number;
  bearing?: number;
  offsetForSheet?: boolean;
  nonce: number;
}

export interface FitBoundsRequest {
  bounds: [[number, number], [number, number]];
  nonce: number;
}
