/**
 * What the Events page shows, worked out from the stored events. Pure functions, so they're easy to test.
 * Times: `nowMinute` counts from midnight at the start of `today` (1:00 AM after midnight, still part of today, is 1500).
 */
import { allEvents as everyEvent, type ShownEvent } from "@/core/classTimes";
import type { CalendarEvent, CategoryColor, DateKey, ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { addDays, daysBetween } from "@/lib/dates";
import { nextOccurrences, occursOn } from "@/lib/events";
import { namesOf } from "@/ui/categories";

export const UPCOMING_DAYS = 14;
/** The category filter value for events with no category. */
export const NO_CATEGORY = "none";
/** And the one for the times of classes, which have no category of their own. */
export const FROM_CLASS = "classes";

const utc = (key: DateKey) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fmt = (key: DateKey, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { ...opts, timeZone: "UTC" }).format(utc(key));

const ordinal = (n: number) => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${tail}`;
};

/** "Once · Tue, Dec 1", "Every day", "Every Tuesday", "Monthly on the 15th". */
export function ruleBase(e: Pick<CalendarEvent, "date" | "recurrence">): string {
  switch (e.recurrence) {
    case "never": return `Once · ${fmt(e.date, { weekday: "short", month: "short", day: "numeric" })}`;
    case "daily": return "Every day";
    case "weekly": return `Every ${fmt(e.date, { weekday: "long" })}`;
    case "monthly": return `Monthly on the ${ordinal(Number(e.date.slice(8)))}`;
  }
}

/** The rule plus its end: "Every Thursday until Dec 10". */
export function ruleText(e: Pick<CalendarEvent, "date" | "recurrence" | "repeatUntil">): string {
  const base = ruleBase(e);
  return e.recurrence !== "never" && e.repeatUntil ? `${base} until ${fmt(e.repeatUntil, { month: "short", day: "numeric" })}` : base;
}

/** These with its location after them, if it has one: "Every Tuesday · Hall 101". */
export const withPlace = (text: string, e: Pick<CalendarEvent, "place">): string => (e.place ? `${text} · ${e.place}` : text);

/** Has this occurrence (on `date`) already finished? Only today's can have; later days haven't started. */
export const hasEnded = (e: CalendarEvent, date: DateKey, today: DateKey, nowMinute: number) =>
  daysBetween(today, date) * 1440 + e.endMinute <= nowMinute;

/** Is it going on right now? */
export const isNow = (e: CalendarEvent, date: DateKey, today: DateKey, nowMinute: number) => {
  const offset = daysBetween(today, date) * 1440;
  return offset + e.startMinute <= nowMinute && nowMinute < offset + e.endMinute;
};

/** Still current: it has a day today or later (today's counts even after it ended; it still belongs to today). */
export const isCurrent = (e: CalendarEvent, today: DateKey) => nextOccurrences(e, today, 1).length > 0;

/**
 * The event's categories that still exist. An event can point at a category that's gone (older data); everywhere
 * else it then shows "No category", so the filter treats it that way too.
 */
export const liveCategories = (e: CalendarEvent, snap: Pick<Snapshot, "categories">): ID[] =>
  e.categoryIds.filter((id) => snap.categories.some((c) => c.id === id));

/** What an event belongs to, in words: its categories, or that it is a class. */
export const eventLabel = (e: ShownEvent, snap: Pick<Snapshot, "categories">): string => (e.fromClass ? "Class" : namesOf(e.categoryIds, snap.categories) || "No category");

/** Does the event pass the category filter? An empty filter lets everything through. */
export function passesFilter(e: ShownEvent, filter: string[], snap: Pick<Snapshot, "categories">): boolean {
  if (filter.length === 0) return true;
  if (e.fromClass) return filter.includes(FROM_CLASS);
  const own = liveCategories(e, snap);
  return filter.some((f) => (f === NO_CATEGORY ? own.length === 0 : own.includes(f)));
}

export interface Occurrence { event: ShownEvent; date: DateKey; ended: boolean; now: boolean }
export interface UpcomingDay { date: DateKey; items: Occurrence[] }

/**
 * Every occurrence in the next 14 days (today included), grouped by day, earliest first. Today's finished ones stay
 * (shown dimmed); `count` leaves them out.
 */
export function upcoming(snap: Snapshot, today: DateKey, nowMinute: number, filter: string[] = []): { days: UpcomingDay[]; count: number } {
  const events = everyEvent(snap).filter((e) => passesFilter(e, filter, snap));
  const days: UpcomingDay[] = [];
  let count = 0;
  for (let i = 0; i < UPCOMING_DAYS; i++) {
    const date = addDays(today, i);
    const items = events
      .filter((e) => occursOn(e, date))
      .sort((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute || a.title.localeCompare(b.title))
      .map((event) => ({ event, date, ended: hasEnded(event, date, today, nowMinute), now: isNow(event, date, today, nowMinute) }));
    count += items.filter((o) => !o.ended).length;
    if (items.length) days.push({ date, items });
  }
  return { days, count };
}

export interface ListedEvent {
  event: ShownEvent;
  /** The next day it happens that hasn't finished yet, or null. */
  next: DateKey | null;
  /** It happens only today, and today's has already finished. */
  endedToday: boolean;
}
export interface AllEvents { repeating: ListedEvent[]; oneOff: ListedEvent[]; past: ListedEvent[] }

/**
 * Each event once: repeating ones, then one-off ones (both soonest first), then past ones (most recent first).
 * Anything with a day today or later is current; only events whose days are all before today are past.
 */
export function allEvents(snap: Snapshot, today: DateKey, nowMinute: number, filter: string[] = []): AllEvents {
  const listed = everyEvent(snap).filter((e) => passesFilter(e, filter, snap)).map((event): ListedEvent => {
    const soon = nextOccurrences(event, today, 2);
    const open = soon.filter((d) => !hasEnded(event, d, today, nowMinute));
    return { event, next: open[0] ?? null, endedToday: soon.length > 0 && open.length === 0 };
  });
  const sortKey = (x: ListedEvent) => x.next ?? (x.endedToday ? today : "9999-12-31");
  const bySoon = (a: ListedEvent, b: ListedEvent) =>
    sortKey(a).localeCompare(sortKey(b)) || a.event.startMinute - b.event.startMinute || a.event.title.localeCompare(b.event.title);
  const current = listed.filter((x) => x.next || x.endedToday);
  return {
    repeating: current.filter((x) => x.event.recurrence !== "never").sort(bySoon),
    oneOff: current.filter((x) => x.event.recurrence === "never").sort(bySoon),
    past: listed.filter((x) => !x.next && !x.endedToday).sort((a, b) => lastDay(b.event).localeCompare(lastDay(a.event)) || a.event.title.localeCompare(b.event.title)),
  };
}

/** The next few days an event happens (finished ones today left out), for the details panel. */
export function comingUp(e: CalendarEvent, today: DateKey, nowMinute: number, count = 4): DateKey[] {
  return nextOccurrences(e, today, count + 1).filter((d) => !hasEnded(e, d, today, nowMinute)).slice(0, count);
}

/** The last day an event happened, for past events: its date, or its end date if it repeated. */
export const lastDay = (e: CalendarEvent): DateKey => (e.recurrence === "never" ? e.date : e.repeatUntil ?? e.date);

/** Categories to offer as filters: every category, plus "Classes" when some class has times and "None" when some event has no category. */
export function filterOptions(snap: Snapshot): { id: ID; name: string; color?: CategoryColor }[] {
  return [
    ...[...snap.categories].sort((a, b) => a.order - b.order).map((c) => ({ id: c.id, name: c.name, color: c.color })),
    ...(everyEvent(snap).some((e) => e.fromClass) ? [{ id: FROM_CLASS, name: "Classes" }] : []),
    ...(snap.events.some((e) => liveCategories(e, snap).length === 0) ? [{ id: NO_CATEGORY, name: "None" }] : []),
  ];
}
