/**
 * What the Events page shows, worked out from the stored events. Pure functions, so they're easy to test.
 * Times: `nowMinute` counts from midnight at the start of `today` (1:00 AM after midnight, still part of today, is 1500).
 */
import { allEvents as everyEvent, type ShownEvent } from "@/core/classTimes";
import { ARRIVALS, type Arrival, type CalendarEvent, type CategoryColor, type DateKey, type ID } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { addDays, daysBetween } from "@/lib/dates";
import { earlierDates, fallsOn, isCancelled, nextOccurrences } from "@/lib/events";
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

export interface Occurrence {
  event: ShownEvent;
  date: DateKey;
  ended: boolean;
  now: boolean;
  cancelled: boolean;
  /** Minutes until it starts, on the next one to start today. */
  startsIn?: number;
}
export interface UpcomingDay { date: DateKey; items: Occurrence[] }

/** Every occurrence in the next 14 days (today included), grouped by day, earliest first. Today's finished ones and cancelled ones stay (shown dimmed). */
export function upcoming(snap: Snapshot, today: DateKey, nowMinute: number, filter: string[] = []): UpcomingDay[] {
  const events = everyEvent(snap).filter((e) => passesFilter(e, filter, snap));
  const days: UpcomingDay[] = [];
  for (let i = 0; i < UPCOMING_DAYS; i++) {
    const date = addDays(today, i);
    const items = events
      .filter((e) => fallsOn(e, date))
      .sort((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute || a.title.localeCompare(b.title))
      .map((event): Occurrence => ({ event, date, ended: hasEnded(event, date, today, nowMinute), now: isNow(event, date, today, nowMinute), cancelled: isCancelled(event, date) }));
    if (i === 0) {
      const next = items.find((o) => !o.cancelled && o.event.startMinute > nowMinute);
      if (next) next.startsIn = next.event.startMinute - nowMinute;
    }
    if (items.length) days.push({ date, items });
  }
  return days;
}

export interface ListedEvent {
  event: ShownEvent;
  /** The next day it happens that hasn't finished yet, or null. */
  next: DateKey | null;
  /** It happens only today, and today's has already finished. */
  endedToday: boolean;
  /** The day it was cancelled, when nothing else is left of it: still to come for current ones, and the day itself for a past one-off. */
  cancelled: DateKey | null;
}
/** A class and its lectures, labs and tutorials that still have a day to come. */
export interface ListedClass { id: ID; name: string; color: CategoryColor; times: ListedEvent[] }
export interface AllEvents { repeating: ListedEvent[]; oneOff: ListedEvent[]; classes: ListedClass[]; past: ListedEvent[] }

/**
 * Each event once: the user's repeating ones, then one-off ones, then the times of classes, class by class (all
 * soonest first), then past ones (most recent first).
 * Anything with a day today or later is current, cancelled or not; only events whose days are all before today are past.
 */
export function allEvents(snap: Snapshot, today: DateKey, nowMinute: number, filter: string[] = []): AllEvents {
  const listed = everyEvent(snap).filter((e) => passesFilter(e, filter, snap)).map((event): ListedEvent => {
    const soon = nextOccurrences(event, today, 2);
    const open = soon.filter((d) => !hasEnded(event, d, today, nowMinute));
    return { event, next: open[0] ?? null, endedToday: soon.length > 0 && open.length === 0, cancelled: soon.length ? null : calledOff(event, today) };
  });
  const sortKey = (x: ListedEvent) => x.next ?? (x.endedToday ? today : x.cancelled ?? "9999-12-31");
  const bySoon = (a: ListedEvent, b: ListedEvent) =>
    sortKey(a).localeCompare(sortKey(b)) || a.event.startMinute - b.event.startMinute || a.event.title.localeCompare(b.event.title);
  const isPast = (x: ListedEvent) => !x.next && !x.endedToday && !(x.cancelled && x.cancelled >= today);
  const current = listed.filter((x) => !isPast(x)).sort(bySoon);
  const own = current.filter((x) => !x.event.fromClass);
  return {
    repeating: own.filter((x) => x.event.recurrence !== "never"),
    oneOff: own.filter((x) => x.event.recurrence === "never"),
    // By each class's soonest time, which comes first in `current`.
    classes: [...new Set(current.flatMap((x) => x.event.fromClass?.id ?? []))].flatMap((id) => {
      const c = snap.classes.find((k) => k.id === id);
      return c ? [{ id, name: c.name, color: c.color, times: current.filter((x) => x.event.fromClass?.id === id) }] : [];
    }),
    past: listed.filter(isPast).sort((a, b) => lastDay(b.event).localeCompare(lastDay(a.event)) || a.event.title.localeCompare(b.event.title)),
  };
}

/** What a class's time is, without the class's name: "Lecture". */
export const kindOf = (e: ShownEvent, className: string): string => {
  const kind = e.title.slice(className.length).trim();
  return kind.charAt(0).toUpperCase() + kind.slice(1);
};

/** "Tue" */
export const weekdayShort = (key: DateKey): string => fmt(key, { weekday: "short" });

/** The next few days an event happens (finished ones today left out), for the details panel. */
export function comingUp(e: CalendarEvent, today: DateKey, nowMinute: number, count = 4): DateKey[] {
  return nextOccurrences(e, today, count + 1).filter((d) => !hasEnded(e, d, today, nowMinute)).slice(0, count);
}

/** For an event with nothing left to come: the next day it would have been on, or a one-off's own day, if that was cancelled. Otherwise null. */
export function calledOff(e: CalendarEvent, today: DateKey): DateKey | null {
  const day = e.recurrence === "never" ? e.date : nextOccurrences({ ...e, cancelled: undefined }, today, 1)[0];
  return day && isCancelled(e, day) ? day : null;
}

/** The dates the details panel lists, in order: the `later` next ones from today on, and the `earlier` ones before today. Cancelled ones are there too. `more` says whether there are others on either side. */
export function panelDates(e: CalendarEvent, today: DateKey, earlier: number, later: number): { dates: DateKey[]; more: { earlier: boolean; later: boolean } } {
  const before = earlierDates(e, today, earlier + 1);
  const after = nextOccurrences({ ...e, cancelled: undefined }, today, later + 1);
  return { dates: [...before.slice(0, earlier).reverse(), ...after.slice(0, later)], more: { earlier: before.length > earlier, later: after.length > later } };
}

/** How the user made it to this day, if they marked it. */
export const arrivalOn = (e: CalendarEvent, date: DateKey): Arrival | undefined => e.attendance?.find((x) => x.date === date)?.how;

/** Can it be marked early, late or missed on this day? From the day itself on, so arriving early can be marked before it starts. */
export const canMark = (date: DateKey, today: DateKey, nowMinute: number): boolean => date <= addDays(today, Math.floor(nowMinute / 1440));

export interface AttendanceShare { how: Arrival; count: number; percent: number }
export interface Attendance { total: number; shares: AttendanceShare[] }

/** The marks counted. Null when there are none. */
export function sharesOf(marks: { how: Arrival }[]): Attendance | null {
  if (!marks.length) return null;
  const shares = ARRIVALS.map((how) => {
    const count = marks.filter((x) => x.how === how).length;
    return { how, count, percent: Math.round((count / marks.length) * 100) };
  });
  return { total: marks.length, shares };
}

/**
 * How often the user was early, late or missed it, out of the days they marked. Cancelled days don't count, and days
 * from before the event was moved still do. Null when nothing is marked.
 */
export const attendanceShares = (e: Pick<CalendarEvent, "attendance" | "cancelled">): Attendance | null =>
  sharesOf((e.attendance ?? []).filter((x) => !e.cancelled?.includes(x.date)));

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
