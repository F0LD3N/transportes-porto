export type TransitMode = "metro" | "stcp";

export type StcpDataSource = "live_gps" | "schedule_sim";

export type StcpGroupId =
  | "porto"
  | "matosinhos"
  | "maia"
  | "valongo"
  | "gondomar"
  | "gaia"
  | "madrugada";

export interface StcpGroupMeta {
  id: StcpGroupId;
  label: string;
  shortLabel: string;
  color: string;
  textColor: string;
  lineIds: string[];
}

export const STCP_GROUPS: StcpGroupMeta[] = [
  {
    id: "porto",
    label: "Linhas Porto (200, 300, 400)",
    shortLabel: "Porto",
    color: "#0072CE",
    textColor: "#FFFFFF",
    lineIds: [
      "200", "201", "202", "203", "204", "205", "206", "207", "208", "209",
      "300", "301", "302", "303", "304", "305",
      "400", "401", "402", "403", "404", "ZC",
    ],
  },
  {
    id: "matosinhos",
    label: "Linhas Matosinhos (500)",
    shortLabel: "Matosinhos",
    color: "#F59E0B",
    textColor: "#18181B",
    lineIds: ["500", "501", "502", "503", "504", "505", "506", "507", "508"],
  },
  {
    id: "maia",
    label: "Linhas Maia (600)",
    shortLabel: "Maia",
    color: "#16A34A",
    textColor: "#FFFFFF",
    lineIds: ["600", "601", "602", "603", "604", "605"],
  },
  {
    id: "valongo",
    label: "Linhas Valongo (700)",
    shortLabel: "Valongo",
    color: "#DC2626",
    textColor: "#FFFFFF",
    lineIds: ["700", "701", "702", "703", "704", "705", "706", "707"],
  },
  {
    id: "gondomar",
    label: "Linhas Gondomar (800)",
    shortLabel: "Gondomar",
    color: "#9333EA",
    textColor: "#FFFFFF",
    lineIds: ["800", "801", "802", "803", "804", "805", "806"],
  },
  {
    id: "gaia",
    label: "Linhas Vila Nova de Gaia (900)",
    shortLabel: "V. N. de Gaia",
    color: "#F97316",
    textColor: "#FFFFFF",
    lineIds: ["900", "901", "902", "903", "904", "905", "906", "907"],
  },
  {
    id: "madrugada",
    label: "Rede da Madrugada (M)",
    shortLabel: "Madrugada",
    color: "#1E293B",
    textColor: "#FFFFFF",
    lineIds: [
      "1M", "2M", "3M", "4M", "5M", "7M",
      "8M", "9M", "10M", "11M", "12M", "13M",
    ],
  },
];

export const STCP_GROUP_MAP = new Map<StcpGroupId, StcpGroupMeta>(
  STCP_GROUPS.map((g) => [g.id, g])
);

export interface StcpStop {
  id: string;
  code: string;
  name: string;
  lat: number;
  lng: number;
}

export interface StcpStopWithLines extends StcpStop {
  lines: string[];
}

export interface StcpLine {
  id: string;
  groupId: StcpGroupId;
  name: string;
  color: string;
  textColor: string;
  terminals: [string, string];
  headwayMin: number;
  stops: StcpStop[];
  stopsInbound?: StcpStop[];
  /** GeoJSON coordinate order: [lng, lat] (direction 0 / outbound) */
  shape: [number, number][];
  /** GeoJSON coordinate order: [lng, lat] (direction 1 / inbound) */
  shapeInbound?: [number, number][];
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
  groupId: StcpGroupId;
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
