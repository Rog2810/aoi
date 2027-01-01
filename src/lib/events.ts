import { addDays, daysBetween } from "./dates";

/** The parts of an event that decide which days it falls on. */
export interface EventDays {
  date: string; // first occurrence
  recurrence: "never" | "daily" | "weekly" | "monthly";
  /** Last day a repeating event may fall on. Missing means it repeats forever. */
  repeatUntil?: string;
  /** Days it was called off. */
  cancelled?: string[];
}

/** Does this event happen on the local date `key`? Not on days it was cancelled. */
export const occursOn = (e: EventDays, key: string): boolean => fallsOn(e, key) && !e.cancelled?.includes(key);

/** Would it be on this date, but was it cancelled? */
export const isCancelled = (e: EventDays, key: string): boolean => Boolean(e.cancelled?.includes(key)) && fallsOn(e, key);

/** Does this event, or one of its repeats, fall on the local date `key`, cancelled or not? Extend here for richer recurrence. */
export function fallsOn(e: EventDays, key: string): boolean {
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

/** Up to `count` dates before `before` that the event falls on, cancelled or not, latest first. */
export function earlierDates(e: EventDays, before: string, count: number): string[] {
  const out: string[] = [];
  const last = e.recurrence === "never" ? e.date : e.repeatUntil;
  for (let key = last && last < before ? last : addDays(before, -1); key >= e.date && out.length < count; key = addDays(key, -1)) {
    if (fallsOn(e, key)) out.push(key);
  }
  return out;
}

/** Up to `count` dates on or after `from` when the event happens, earliest first. */
export function nextOccurrences(e: EventDays, from: string, count: number): string[] {
  const out: string[] = [];
  const start = e.date > from ? e.date : from;
  // Monthly events can skip months that lack their day (the 31st), so they look further ahead.
  // So do ones with cancelled days.
  const tries = count + (e.cancelled?.length ?? 0);
  const limit = e.recurrence === "monthly" ? 400 * tries : e.recurrence === "weekly" ? 7 * tries : tries;
  for (let i = 0; i <= limit && out.length < count; i++) {
    const key = addDays(start, i);
    if (e.recurrence !== "never" && e.repeatUntil && key > e.repeatUntil) break;
    if (occursOn(e, key)) out.push(key);
    if (e.recurrence === "never") break;
  }
  return out;
}
