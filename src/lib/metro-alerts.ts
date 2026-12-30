import { ALL_LINE_IDS, type LineId } from "@/types/metro";

export interface MetroLineAlert {
  id: string;
  title: string;
  message: string;
  lines: LineId[];
  severity: "warning" | "critical" | "info";
  source: "official" | "local";
}

const DISRUPTION_KEYWORDS =
  /perturba[çc][ãa]o|interrup[çc][ãa]o|interrompid|condicionament|suspens[ãa]o|suspens|avaria|atraso|altera[çc][ãa]o\s+de\s+circula/i;

const LINE_MENTION_RE = /\blinha(?:s)?\s+([A-F](?:\s*(?:,|e|\/|-)\s*[A-F])*)\b/gi;

function stripHtml(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractLineIds(text: string): LineId[] {
  const found = new Set<LineId>();
  let match: RegExpExecArray | null;
  LINE_MENTION_RE.lastIndex = 0;
  while ((match = LINE_MENTION_RE.exec(text)) !== null) {
    const letters = match[1].toUpperCase().match(/[A-F]/g) ?? [];
    for (const ch of letters) {
      if (ALL_LINE_IDS.includes(ch as LineId)) {
        found.add(ch as LineId);
      }
    }
  }
  return [...found];
}

/**
 * Safely scans official Metro do Porto HTML for active disruption notices
 * mentioning specific lines (A–F). Returns [] when none are found.
 */
export function parseMetroAlertsFromHtml(html: string): MetroLineAlert[] {
  if (!html || html.length === 0) return [];

  const blocks: string[] = [];
  const blockRe = /<(?:div|article|section|li|p)[^>]*class="[^"]*(?:alert|aviso|warning|notice|status|perturba|disturb)[^"]*"[^>]*>([\s\S]{15,600}?)<\/(?:div|article|section|li|p)>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) !== null) {
    const clean = stripHtml(m[1]);
    if (clean.length >= 20 && clean.length <= 400) {
      blocks.push(clean);
    }
  }

  const results: MetroLineAlert[] = [];
  const seen = new Set<string>();

  for (const text of blocks) {
    if (!DISRUPTION_KEYWORDS.test(text)) continue;
    const lines = extractLineIds(text);
    if (lines.length === 0) continue;

    const key = `${lines.join(",")}|${text.slice(0, 60).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const isCritical = /interrup|interrompid|suspens/i.test(text);
    results.push({
      id: `mdp_${key.replace(/[^a-z0-9]/gi, "").slice(0, 24)}`,
      title: isCritical ? "Circulação interrompida" : "Perturbação no serviço",
      message: text.slice(0, 220),
      lines,
      severity: isCritical ? "critical" : "warning",
      source: "official",
    });
  }

  return results.slice(0, 6);
}
