import type { CalendarEvent } from "../domain/types";
import { addDays, daysBetween } from "./dates";

/** Does this event, or one of its repeats, fall on the local date `key`? Extend here for richer recurrence. */
export function occursOn(e: Pick<CalendarEvent, "date" | "recurrence">, key: string): boolean {
  const gap = daysBetween(e.date, key);
  if (gap < 0) return false;
  switch (e.recurrence) {
    case "never": return gap === 0;
    case "daily": return true;
    case "weekly": return gap % 7 === 0;
    case "monthly": return key.slice(8) === e.date.slice(8);
  }
}

/** The first date on or after `today` when the event happens, or null for a one-off event that is already over. */
export function nextOccurrence(e: Pick<CalendarEvent, "date" | "recurrence">, today: string): string | null {
  const from = e.date > today ? e.date : today;
  const limit = e.recurrence === "monthly" ? 400 : 8; // monthly can skip months that lack the day
  for (let i = 0; i <= limit; i++) {
    const key = addDays(from, i);
    if (occursOn(e, key)) return key;
  }
  return null;
}
