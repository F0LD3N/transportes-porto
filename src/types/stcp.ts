import type {
  BusDataSource,
  BusGroupMeta,
  BusLine,
  BusStop,
  BusStopArrival,
  BusStopWithLines,
  BusVehicle,
  BusVehiclesApiResponse,
  RawLiveBusVehicle,
  TransitMode,
} from "@/types/bus";

export type { TransitMode };
export type StcpDataSource = BusDataSource;

export type StcpGroupId =
  | "porto"
  | "matosinhos"
  | "maia"
  | "valongo"
  | "gondomar"
  | "gaia"
  | "madrugada";

export type StcpGroupMeta = BusGroupMeta<StcpGroupId>;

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
    lineIds: ["800", "801", "803", "804", "805", "806"],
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

export type StcpStop = BusStop;
export type StcpStopWithLines = BusStopWithLines;
export type StcpLine = BusLine<StcpGroupId>;
export type RawLiveStcpVehicle = RawLiveBusVehicle;
export type StcpVehiclesApiResponse = BusVehiclesApiResponse;
export type StcpVehicle = BusVehicle;
export type StcpStopArrival = BusStopArrival;

/** STCP starts completely clean with no lines pre-selected */
export const DEFAULT_ACTIVE_STCP_LINES: readonly string[] = [];
