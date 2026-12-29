export const DAY_SEC = 86_400;

export type ServiceDayType = "weekday" | "saturday" | "sunday";

export interface PortoTimeInfo {
  daySeconds: number;
  dayType: ServiceDayType;
  hour: number;
  minute: number;
}

const PORTO_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Lisbon",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

export function normalizeDaySec(sec: number): number {
  return ((sec % DAY_SEC) + DAY_SEC) % DAY_SEC;
}

export function getPortoTimeInfo(date: Date = new Date()): PortoTimeInfo {
  const parts = PORTO_FORMATTER.formatToParts(date);
  let weekdayStr = "Mon";
  let rawHour = 0;
  let minute = 0;
  let second = 0;

  for (const p of parts) {
    if (p.type === "weekday") weekdayStr = p.value;
    else if (p.type === "hour") rawHour = Number(p.value);
    else if (p.type === "minute") minute = Number(p.value);
    else if (p.type === "second") second = Number(p.value);
  }

  const hour = rawHour === 24 ? 0 : rawHour;
  const dayType: ServiceDayType =
    weekdayStr === "Sat"
      ? "saturday"
      : weekdayStr === "Sun"
        ? "sunday"
        : "weekday";

  const daySeconds =
    hour * 3600 + minute * 60 + second + date.getMilliseconds() / 1000;

  return { daySeconds, dayType, hour, minute };
}

export function getPortoDaySeconds(date: Date = new Date()): number {
  return getPortoTimeInfo(date).daySeconds;
}

/** Metro do Porto typical operating window: 05:50 to 01:25 (Europe/Lisbon). */
export function isMetroServiceOpen(daySec: number): boolean {
  const norm = normalizeDaySec(daySec);
  const openSec = 5 * 3600 + 50 * 60; // 05:50
  const closeSec = 1 * 3600 + 25 * 60; // 01:25
  return norm >= openSec || norm <= closeSec;
}

/**
 * Checks whether a departure second `depSec` (0..86399) falls inside `[startSec, endSec]`.
 * Supports windows crossing midnight via `endSec > 86400` (e.g. `[19800, 90000]` for 05:30–01:00).
 */
export function isInServiceWindow(
  depSec: number,
  startSec: number,
  endSec: number
): boolean {
  const norm = normalizeDaySec(depSec);
  if (endSec > DAY_SEC) {
    return norm >= startSec || norm <= endSec - DAY_SEC;
  }
  if (startSec > endSec) {
    return norm >= startSec || norm <= endSec;
  }
  return norm >= startSec && norm <= endSec;
}

export function formatClock(sec: number): string {
  const norm = Math.floor(normalizeDaySec(sec));
  const h = Math.floor(norm / 3600);
  const m = Math.floor((norm % 3600) / 60);
  const s = norm % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatClockShort(sec: number): string {
  const norm = Math.floor(normalizeDaySec(sec));
  const h = Math.floor(norm / 3600);
  const m = Math.floor((norm % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatDistance(meters: number): string {
  if (meters <= 0) return "0 m";
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

export function formatEta(sec: number): string {
  if (sec <= 0) return "Agora";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m >= 10) return `${m} min`;
  return s >= 15 ? `${m}m ${s}s` : `${m} min`;
}
