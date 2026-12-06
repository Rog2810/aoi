import { addDays, daysBetween } from "@/lib/dates";
import type { DateKey } from "@/core/model";

/** Minutes from midnight as 24-hour time: 545 -> "09:05". */
export const hm = (minute: number): string => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** The local clock time of a stored moment: "14:32". */
export const timeOf = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : hm(d.getHours() * 60 + d.getMinutes());
};

const utc = (key: DateKey) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
/** "Dec 10" */
export const shortDate = (key: DateKey): string => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" }).format(utc(key));
/** "December 10, 2026" */
export const longDate = (key: DateKey): string => new Intl.DateTimeFormat(undefined, { dateStyle: "long", timeZone: "UTC" }).format(utc(key));

/** "Today", "Tomorrow", "Yesterday", or "Wed, Dec 3". */
export function dayName(key: DateKey, today: DateKey): string {
  if (key === today) return "Today";
  if (key === addDays(today, 1)) return "Tomorrow";
  if (key === addDays(today, -1)) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(utc(key));
}

/** "Today 11:00–11:45" */
export const slotText = (date: DateKey, start: number, end: number, today: DateKey): string => `${dayName(date, today)} ${hm(start)}–${hm(end)}`;

/** Days from today to a due date, with the small label shown under the number. */
export function daysLeft(due: DateKey, today: DateKey): { n: number; label: "DAYS" | "DAY" | "TODAY" | "LATE"; late: boolean } {
  const n = daysBetween(today, due);
  if (n < 0) return { n: -n, label: "LATE", late: true };
  if (n === 0) return { n: 0, label: "TODAY", late: false };
  return { n, label: n === 1 ? "DAY" : "DAYS", late: false };
}

/** "3 h 30 min", "45 min", "2 h" */
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
}

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The top bar clock: "2026/12/01" and "15:15" (the calendar date, not the user's day). */
/**
 * The top bar's date and time. "numeric": 2026/12/01 15:15 with a short weekday beside it;
 * "words": Tuesday, 1 December 15:15 (the weekday is already in the date, so none beside it).
 */
export function clockParts(now: Date, style: "numeric" | "words" = "numeric"): { date: string; time: string; weekday: string } {
  const p = (n: number) => String(n).padStart(2, "0");
  const time = `${p(now.getHours())}:${p(now.getMinutes())}`;
  if (style === "words") return { date: new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(now), time, weekday: "" };
  return {
    date: `${now.getFullYear()}/${p(now.getMonth() + 1)}/${p(now.getDate())}`,
    time,
    weekday: new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(now).toUpperCase(),
  };
}
