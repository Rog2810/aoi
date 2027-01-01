/** What the Home page shows, worked out from the snapshot. Pure functions, so they are easy to test. */
import { dayOf } from "@/core/day";
import { allEvents, type ShownEvent } from "@/core/classTimes";
import type { CalendarEvent, DateKey, ID, Reminder, Task } from "@/core/model";
import { minutesWorked, sessionsFinished } from "@/core/worked";
import type { Snapshot } from "@/core/snapshot";
import { addDays, daysBetween } from "@/lib/dates";
import { nextOccurrences } from "@/lib/events";
import { categoryColor } from "@/ui/categories";
import { dayName } from "@/ui/format";
import { byDue } from "@/features/tasks/view";
import { eventsInDay, nowMinute, sessionsInDay } from "@/features/timebox/view";

/* ---------------------------------------------------------------- month calendar */

export interface CalendarSpan { taskId: ID; color: string }
export interface CalendarCell {
  date: DateKey;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  /** 0-4: how much open work runs through this day (shading). */
  level: 0 | 1 | 2 | 3 | 4;
  /** Open tasks running through this day (see taskSpan), in the agenda's order. */
  spans: CalendarSpan[];
  /** Open tasks due this day. */
  dues: CalendarSpan[];
}

const level = (n: number): CalendarCell["level"] => (n === 0 ? 0 : n <= 2 ? 1 : n === 3 ? 2 : n === 4 ? 3 : 4);

/** "2026-12" → the first day of that month. */
export const monthStart = (month: string): DateKey => `${month}-01`;
export const shiftMonth = (month: string, by: number): string => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
/** The Calendar page, open on this month. */
export const calendarUrl = (month: string): string => `/calendar?month=${month}`;
/** The month in a calendarUrl's query, or null if it has none or isn't a real month. */
export const monthInUrl = (search: string): string | null => {
  const month = new URLSearchParams(search).get("month");
  return month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null;
};

export const monthTitle = (month: string): string =>
  new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

/** The days an open task runs through: from its start date, or the day it was made if it has none, to its due date. Never starts after the due date. */
export function taskSpan(t: Task, dayEnd: number): { from: DateKey; to: DateKey } {
  const start = t.startDate ?? dayOf(new Date(t.createdAt), dayEnd);
  return { from: start < t.dueDate ? start : t.dueDate, to: t.dueDate };
}

/** Six weeks covering the month, starting on the user's week start. */
export function calendarMonth(snap: Snapshot, month: string, today: DateKey): CalendarCell[][] {
  const first = monthStart(month);
  const [y, m] = month.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const start = addDays(first, -((dow - snap.settings.weekStart + 7) % 7));
  const dayEnd = snap.settings.dayEndMinute;
  const spans = snap.tasks
    .filter((t) => !t.closed)
    .map((t) => {
      return { task: t, taskId: t.id, ...taskSpan(t, dayEnd), color: categoryColor(t.categoryIds, snap.categories) };
    })
    .sort((a, b) => byDue(a.task, b.task)); // the agenda's order: due date, due time, then title

  const weeks: CalendarCell[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: CalendarCell[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(start, w * 7 + i);
      const on = spans.filter((x) => x.from <= date && date <= x.to);
      row.push({
        date, day: Number(date.slice(8)), inMonth: date.slice(0, 7) === month, isToday: date === today, level: level(on.length),
        spans: on.map(({ taskId, color }) => ({ taskId, color })),
        dues: on.filter((x) => x.to === date).map(({ taskId, color }) => ({ taskId, color })),
      });
    }
    weeks.push(row);
  }
  return weeks;
}

/** Short weekday names in the user's week order. */
export function weekdayNames(weekStart: 0 | 1): string[] {
  const names = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 10, 29 + i)))); // Nov 29 2026 is a Sunday
  return [...names.slice(weekStart), ...names.slice(0, weekStart)];
}

/* ---------------------------------------------------------------- agenda: events */

export interface AgendaEvent { key: string; event: ShownEvent; date: DateKey }
/** All classes as one entry: the next lecture, lab or tutorial of each, soonest first. */
export interface AgendaClasses { key: "classes"; classes: AgendaEvent[] }

/** How many entries the agenda lists at first, and how many more each time its end comes near. Taller than any panel, so it can scroll. */
export const AGENDA_STEP = 50;

const bySoonest = (a: AgendaEvent, b: AgendaEvent) => a.date.localeCompare(b.date) || a.event.startMinute - b.event.startMinute;

/** The next time each class meets, soonest first. One that has already started isn't next any more, and a class that is over has none. */
export function nextClasses(snap: Snapshot, today: DateKey, nowMin: number): AgendaEvent[] {
  const next = new Map<ID, AgendaEvent>();
  for (const event of allEvents(snap)) {
    if (!event.fromClass) continue;
    // Two, in case today's has started.
    const date = nextOccurrences(event, today, 2).find((d) => d !== today || event.startMinute > nowMin);
    if (!date) continue;
    const found = { key: `${event.id}@${date}`, event, date };
    const best = next.get(event.fromClass.id);
    if (!best || bySoonest(found, best) < 0) next.set(event.fromClass.id, found);
  }
  return [...next.values()].sort(bySoonest);
}

/**
 * The next `count` entries from today on, in time order, however far ahead they are. Today's events that have already
 * ended are left out. It needs a count because an event that repeats forever has no last occurrence. Classes are one
 * entry, placed where the soonest of them falls, so that a term of lectures doesn't bury everything else.
 */
export function upcomingEvents(snap: Snapshot, today: DateKey, nowMin: number, count: number): (AgendaEvent | AgendaClasses)[] {
  const own = allEvents(snap)
    .filter((event) => !event.fromClass)
    .flatMap((event) =>
      // One extra, in case today's has ended.
      nextOccurrences(event, today, count + 1)
        .filter((date) => date !== today || event.endMinute > nowMin)
        .map((date) => ({ key: `${event.id}@${date}`, event, date })))
    .sort(bySoonest);
  const classes = nextClasses(snap, today, nowMin);
  if (classes.length === 0) return own.slice(0, count);
  const before = own.filter((e) => bySoonest(e, classes[0]) <= 0).length;
  return [...own.slice(0, before), { key: "classes" as const, classes }, ...own.slice(before)].slice(0, count);
}

/** The day of an agenda event. One about a year away or more also names the year, so it can't be taken for this year's. */
export const agendaDay = (date: DateKey, today: DateKey): string =>
  daysBetween(today, date) > 330 ? `${dayName(date, today)} ${date.slice(0, 4)}` : dayName(date, today);

export const RECURRENCE_WORDS: Record<CalendarEvent["recurrence"], string> = { never: "once", daily: "daily", weekly: "weekly", monthly: "monthly" };

/* ---------------------------------------------------------------- today's timebox */

/** The hours to draw for today: 07:00–23:00, stretched to fit anything placed earlier or later. Whole hours. */
export function todayRange(snap: Snapshot, today: DateKey, now: Date): { from: number; to: number } {
  const blocks = [...eventsInDay(snap, today), ...sessionsInDay(snap, today, today)];
  const nowMin = nowMinute(today, today, now);
  let from = 7 * 60;
  let to = 23 * 60;
  for (const b of blocks) {
    from = Math.min(from, b.start);
    to = Math.max(to, b.end);
  }
  if (nowMin !== null) {
    from = Math.min(from, nowMin);
    to = Math.max(to, nowMin + 30);
  }
  const win = { from: snap.settings.dayEndMinute, to: snap.settings.dayEndMinute + 24 * 60 };
  return { from: Math.max(win.from, Math.floor(from / 60) * 60), to: Math.min(win.to, Math.ceil(to / 60) * 60) };
}

/* ---------------------------------------------------------------- reminders and stats */

export type ReminderStatus = "ok" | "due" | "overdue";
export interface ReminderCard { reminder: Reminder; days: number; doneToday: boolean; status: ReminderStatus }

/** Days since a reminder was last done, and whether that reaches its interval (due) or passes it (overdue). */
export function reminderStatus(r: Reminder, today: DateKey): { days: number; status: ReminderStatus } {
  const days = Math.max(0, daysBetween(r.lastDoneDay, today));
  return { days, status: days > r.everyDays ? "overdue" : days === r.everyDays ? "due" : "ok" };
}

/** Reminders, the most overdue (relative to each one's interval) first. */
export function reminderCards(snap: Snapshot, today: DateKey): ReminderCard[] {
  return snap.reminders
    .map((reminder) => ({ reminder, ...reminderStatus(reminder, today), doneToday: reminder.lastDoneDay === today }))
    .sort((a, b) => b.days - b.reminder.everyDays - (a.days - a.reminder.everyDays) || a.reminder.title.localeCompare(b.reminder.title));
}

/** What needs attention, for the top bar's Overdue and Today tags: open tasks and reminders, counted apart. */
export function attention(snap: Snapshot, today: DateKey) {
  const open = snap.tasks.filter((t) => !t.closed);
  const rem = snap.reminders.map((r) => reminderStatus(r, today).status);
  return {
    overdue: { tasks: open.filter((t) => t.dueDate < today).length, reminders: rem.filter((x) => x === "overdue").length },
    today: { tasks: open.filter((t) => t.dueDate === today).length, reminders: rem.filter((x) => x === "due").length },
  };
}

/** Today's numbers for the top bar on Home. */
export const todayStats = (snap: Snapshot, today: DateKey) => ({ sessions: sessionsFinished(snap, today, 1), minutes: minutesWorked(snap, today, 1) });
