import { addDays, daysBetween } from "./dates";

/** The parts of an event that decide which days it falls on. */
export interface EventDays {
  date: string; // first occurrence
  recurrence: "never" | "daily" | "weekly" | "monthly";
  /** Last day a repeating event may fall on. Missing means it repeats forever. */
  repeatUntil?: string;
}

/** Does this event, or one of its repeats, fall on the local date `key`? Extend here for richer recurrence. */
export function occursOn(e: EventDays, key: string): boolean {
  const gap = daysBetween(e.date, key);
  if (gap < 0) return false;
  if (e.recurrence === "never") return gap === 0;
  if (e.repeatUntil && key > e.repeatUntil) return false; // stopped repeating
  switch (e.recurrence) {
    case "daily": return true;
    case "weekly": return gap % 7 === 0;
    case "monthly": return key.slice(8) === e.date.slice(8);
  }
}

/** The first date on or after `today` when the event happens, or null when it has no more days. */
export function nextOccurrence(e: EventDays, today: string): string | null {
  return nextOccurrences(e, today, 1)[0] ?? null;
}

/** Up to `count` dates on or after `from` when the event happens, earliest first. */
export function nextOccurrences(e: EventDays, from: string, count: number): string[] {
  const out: string[] = [];
  const start = e.date > from ? e.date : from;
  // Monthly events can skip months that lack their day (the 31st), so they look further ahead.
  const limit = e.recurrence === "monthly" ? 400 * count : e.recurrence === "weekly" ? 7 * count : count;
  for (let i = 0; i <= limit && out.length < count; i++) {
    const key = addDays(start, i);
    if (e.recurrence !== "never" && e.repeatUntil && key > e.repeatUntil) break;
    if (occursOn(e, key)) out.push(key);
    if (e.recurrence === "never") break;
  }
  return out;
}
