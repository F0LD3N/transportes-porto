import type { BusGroupMeta, BusLine } from "@/types/bus";

export type UnirGroupId = "lote1" | "lote2" | "lote3" | "lote4" | "lote5";

export type UnirGroupMeta = BusGroupMeta<UnirGroupId>;

export const UNIR_ACCENT_COLOR = "#009B77";

export const UNIR_GROUPS: UnirGroupMeta[] = [
  {
    id: "lote1",
    label: "Lote 1 — Matosinhos · Maia · Trofa",
    shortLabel: "Matosinhos · Maia · Trofa",
    color: "#009B77",
    textColor: "#FFFFFF",
    lineIds: [],
  },
  {
    id: "lote2",
    label: "Lote 2 — Santo Tirso · Valongo · Gondomar · Paredes",
    shortLabel: "Valongo · Gondomar · S. Tirso",
    color: "#0284C7",
    textColor: "#FFFFFF",
    lineIds: [],
  },
  {
    id: "lote3",
    label: "Lote 3 — Póvoa de Varzim · Vila do Conde",
    shortLabel: "Póvoa · Vila do Conde",
    color: "#2563EB",
    textColor: "#FFFFFF",
    lineIds: [],
  },
  {
    id: "lote4",
    label: "Lote 4 — Vila Nova de Gaia · Espinho",
    shortLabel: "Gaia · Espinho",
    color: "#D97706",
    textColor: "#FFFFFF",
    lineIds: [],
  },
  {
    id: "lote5",
    label: "Lote 5 — Feira · S.J. Madeira · O. Azeméis · V. Cambra · Arouca",
    shortLabel: "Feira · S.J. Madeira · Arouca",
    color: "#7C3AED",
    textColor: "#FFFFFF",
    lineIds: [],
  },
];

export const UNIR_GROUP_MAP = new Map<UnirGroupId, UnirGroupMeta>(
  UNIR_GROUPS.map((g) => [g.id, g])
);

export type UnirLine = BusLine<UnirGroupId>;
