import type { CalendarEvent } from "../domain/types";
import { nextOccurrence } from "./events";

export type EventSort = "date" | "time" | "title";
export const NO_CATEGORY = "none";

export interface EventFilters {
  category: string; // "all", NO_CATEGORY, or a category id
  recurrence: "all" | CalendarEvent["recurrence"];
  showPast: boolean;
}
export interface ListedEvent { event: CalendarEvent; next: string | null }
export interface EventGroup { id: string; name: string; items: ListedEvent[] }

/** The events to show: filtered, then sorted. By date means upcoming first (by next occurrence), then past ones, newest first. */
export function listEvents(events: CalendarEvent[], today: string, f: EventFilters, sort: EventSort): ListedEvent[] {
  const kept = events
    .map((event): ListedEvent => ({ event, next: nextOccurrence(event, today) }))
    .filter(({ event, next }) => {
      if (next === null && !f.showPast) return false;
      if (f.recurrence !== "all" && event.recurrence !== f.recurrence) return false;
      if (f.category === "all") return true;
      return f.category === NO_CATEGORY ? event.categoryIds.length === 0 : event.categoryIds.includes(f.category);
    });
  const byTitle = (a: ListedEvent, b: ListedEvent) => a.event.title.localeCompare(b.event.title);
  return kept.sort((a, b) => {
    if (sort === "title") return byTitle(a, b);
    if (sort === "time") return a.event.startMinute - b.event.startMinute || byTitle(a, b);
    if (a.next && b.next) return a.next.localeCompare(b.next) || a.event.startMinute - b.event.startMinute;
    if (a.next) return -1;
    if (b.next) return 1;
    return b.event.date.localeCompare(a.event.date);
  });
}

/** Separate lists per category. An event goes in the list of its first category, so it never appears twice. */
export function groupByCategory(list: ListedEvent[], categories: { id: string; name: string }[]): EventGroup[] {
  const known = (x: ListedEvent) => categories.some((c) => c.id === x.event.categoryIds[0]);
  const groups = categories.map((c) => ({ id: c.id, name: c.name, items: list.filter((x) => x.event.categoryIds[0] === c.id) }));
  const none = { id: NO_CATEGORY, name: "No category", items: list.filter((x) => !known(x)) };
  return [...groups, none].filter((g) => g.items.length > 0);
}
