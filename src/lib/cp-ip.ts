import { normalizeSearchText } from "@/lib/geo";
import { DAY_SEC } from "@/lib/time";
import type { CpLiveDepartureStatus } from "@/types/cp";

/**
 * Converts our CP GTFS station ID (e.g. "cp_94_1008", "cp_94_38000")
 * into Infraestruturas de Portugal's 7-digit station code ("9401008", "9438000").
 */
export function cpStationIdToIpCode(stationId: string): string | null {
  const m = stationId.match(/^cp_(\d{2})_(\d{1,5})$/);
  if (!m) return null;
  return `${m[1]}${m[2].padStart(5, "0")}`;
}

export function parseIpObservations(obs: string): {
  delayMin: number;
  cancelled: boolean;
} {
  const text = String(obs || "").trim();
  if (!text) return { delayMin: 0, cancelled: false };

  const cancelled = /suprimid|cancelad/i.test(text);
  let delayMin = 0;

  const m1 = text.match(/atraso\s+de\s+(\d+)\s*min/i);
  const m2 = text.match(/\+\s*(\d+)\s*min/i);
  const m3 = text.match(/(\d+)\s*min(?:uto)?s?\s+de\s+atraso/i);

  const raw = m1?.[1] ?? m2?.[1] ?? m3?.[1];
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0 && parsed < 300) {
      delayMin = Math.round(parsed);
    }
  }

  return { delayMin, cancelled };
}

function parseClockToSec(hhmm: string): number {
  const m = String(hhmm || "").match(/(\d{1,2}):(\d{2})/);
  if (!m) return -1;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (Number.isNaN(h) || Number.isNaN(min) || h > 24 || min > 59) return -1;
  return h * 3600 + min * 60;
}

interface IpNodeItem {
  NComboio1?: string | number;
  DataHoraPartidaChegada?: string;
  DataHoraPartidaChegada_PL?: string;
  NomeEstacaoDestino?: string;
  Observacoes?: string;
  TipoServico?: string;
  ComboioPassou?: boolean;
}

interface IpResponseGroup {
  TipoMovimento?: number;
  NodesComboioTabelsPartidasChegadas?: IpNodeItem[];
}

interface IpPayload {
  response?: IpResponseGroup[];
}

export function parseIpDeparturesPayload(raw: unknown): CpLiveDepartureStatus[] {
  if (!raw || typeof raw !== "object") return [];
  const payload = raw as IpPayload;
  if (!Array.isArray(payload.response)) return [];

  const items: CpLiveDepartureStatus[] = [];

  for (const group of payload.response) {
    const nodes = group?.NodesComboioTabelsPartidasChegadas;
    if (!Array.isArray(nodes)) continue;

    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      if (node.ComboioPassou === true) continue;

      const timeStr = String(
        node.DataHoraPartidaChegada_PL || node.DataHoraPartidaChegada || ""
      ).trim();
      const scheduledSec = parseClockToSec(timeStr);
      if (scheduledSec < 0) continue;

      const obs = String(node.Observacoes || "").trim();
      const { delayMin, cancelled } = parseIpObservations(obs);

      items.push({
        trainNumber: String(node.NComboio1 ?? "").trim(),
        scheduledTime: timeStr.slice(0, 5),
        scheduledSec,
        destination: String(node.NomeEstacaoDestino ?? "").trim(),
        service: String(node.TipoServico ?? "").trim(),
        delayMin,
        cancelled,
        rawStatus: obs,
      });
    }
  }

  return items;
}

function circularSecDiff(a: number, b: number): number {
  const diff = Math.abs(a - b) % DAY_SEC;
  return Math.min(diff, DAY_SEC - diff);
}

/**
 * Matches a GTFS scheduled CP departure against live IP status records
 * by normalized destination name and scheduled time within ±4 minutes.
 */
export function matchCpDepartureStatus(
  dep: { headsign: string; scheduledSec?: number },
  ipItems: CpLiveDepartureStatus[]
): CpLiveDepartureStatus | null {
  if (
    ipItems.length === 0 ||
    typeof dep.scheduledSec !== "number" ||
    dep.scheduledSec < 0
  ) {
    return null;
  }

  const normHead = normalizeSearchText(dep.headsign);
  let best: CpLiveDepartureStatus | null = null;
  let bestDiff = 240; // ±4 minutes max tolerance

  for (const item of ipItems) {
    const diff = circularSecDiff(item.scheduledSec, dep.scheduledSec);
    if (diff > bestDiff) continue;

    const normDest = normalizeSearchText(item.destination);
    const destMatch =
      !normDest ||
      !normHead ||
      normDest.includes(normHead) ||
      normHead.includes(normDest) ||
      normHead.split(/\s+/).some((tok) => tok.length >= 4 && normDest.includes(tok));

    if (!destMatch) continue;

    if (diff < bestDiff) {
      bestDiff = diff;
      best = item;
    }
  }

  return best;
}
