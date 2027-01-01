/** What the Calendar page shows, worked out from the snapshot. Pure functions, so they are easy to test. */
import { allEvents, type ShownEvent } from "@/core/classTimes";
import { dayWindow } from "@/core/commands/schedule";
import { weekStartOf } from "@/core/day";
import type { DateKey, ID, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { calendarMonth, monthStart, shiftMonth, taskSpan, type CalendarCell } from "@/features/home/view";
import { byDue } from "@/features/tasks/view";
import { eventsInDay, sessionsInDay, type EventBlock, type SessionBlock } from "@/features/timebox/view";
import { addDays } from "@/lib/dates";
import { isCancelled, occursOn } from "@/lib/events";
import { categoryColor } from "@/ui/categories";

/** A Home calendar day plus its events. */
export interface CalendarDay extends CalendarCell { events: ShownEvent[] }

export interface DayDetail {
  /** Only filled in for today. */
  overdue: Task[];
  events: ShownEvent[];
  /** Events that would be on this day, but were called off. */
  cancelled: ShownEvent[];
  due: Task[];
  /** Running through the day, but not due on it. */
  running: Task[];
}

/** The events that happen on this date, earliest first. */
export function eventsOn(snap: Snapshot, date: DateKey): ShownEvent[] {
  return allEvents(snap)
    .filter((e) => occursOn(e, date))
    .sort((a, b) => a.startMinute - b.startMinute);
}

/** The Home calendar's six weeks, with each day's events added. */
export function calendarPage(snap: Snapshot, month: string, today: DateKey): CalendarDay[][] {
  return calendarMonth(snap, month, today).map((week) =>
    week.map((cell) => ({
      ...cell,
      events: eventsOn(snap, cell.date),
    }))
  );
}

/** One day for the day panel. Overdue tasks only show on today. */
export function dayDetail(snap: Snapshot, date: DateKey, today: DateKey): DayDetail {
  const dayEnd = snap.settings.dayEndMinute;
  const open = snap.tasks
    .filter((t) => !t.closed)
    .sort(byDue);
  const through = open.filter((t) => {
    const span = taskSpan(t, dayEnd);
    return span.from <= date && date <= span.to;
  });
  return {
    overdue: date === today ? open.filter((t) => (t.dueDate < today)) : [],
    events: eventsOn(snap, date),
    cancelled: allEvents(snap).filter((e) => isCancelled(e, date)).sort((a, b) => a.startMinute - b.startMinute),
    due: through.filter((t) => (t.dueDate === date)),
    running: through.filter((t) => (t.dueDate !== date)),
  };
}

/** Open tasks due from `from` up to, but not on, `until`, and how many times an event happens in that time. */
function countsBetween(snap: Snapshot, from: DateKey, until: DateKey): { due: number; events: number } {
  let events = 0;
  for (let d = from; d < until; d = addDays(d, 1)) events += allEvents(snap).filter((e) => occursOn(e, d)).length;
  return { due: snap.tasks.filter((t) => !t.closed && t.dueDate >= from && t.dueDate < until).length, events };
}
export const monthCounts = (snap: Snapshot, month: string) => countsBetween(snap, monthStart(month), monthStart(shiftMonth(month, 1)));
export const weekCounts = (snap: Snapshot, first: DateKey) => countsBetween(snap, first, addDays(first, 7));

const DAY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** The day a key moves to: arrows by day or week, Page Up/Down by month (Jan 31 → Feb 28). Null for any other key. */
export function moveDay(date: DateKey, key: string): DateKey | null {
  if (key in DAY_STEPS) return addDays(date, DAY_STEPS[key]);
  if (key !== "PageUp" && key !== "PageDown") return null;
  const month = shiftMonth(date.slice(0, 7), key === "PageUp" ? -1 : 1);
  const last = addDays(monthStart(shiftMonth(month, 1)), -1);
  const same = `${month}-${date.slice(8)}`;
  return same < last ? same : last;
}

/* ---------------------------------------------------------------- seven days */

export type CalendarView = "month" | "week";

/** Where a block sits across its day: `lane` of `lanes` equal columns. */
export interface Lane { lane: number; lanes: number }

export interface WeekDay {
  date: DateKey;
  isToday: boolean;
  /** Open tasks due this day, in the agenda's order. */
  dues: { task: Task; color: string }[];
  /** As in the Timebox, something after midnight but before the day ends belongs to the day before. */
  events: (EventBlock & Lane & { event: ShownEvent })[];
  sessions: (SessionBlock & Lane)[];
}

export interface WeekPage {
  days: WeekDay[];
  /** The hours to draw, in minutes: 08:00–20:00, stretched to whole hours around anything earlier or later. */
  from: number;
  to: number;
}

/** Puts blocks that overlap side by side. Each run of overlapping blocks shares the width equally. */
export function lanesOf(blocks: { id: ID; start: number; end: number }[]): Map<ID, Lane> {
  const out = new Map<ID, Lane>();
  let run: ID[] = [];
  let ends: number[] = []; // when each lane of the run is free again
  let runEnd = -Infinity;
  const close = () => {
    for (const id of run) out.get(id)!.lanes = ends.length;
    run = [];
    ends = [];
  };
  for (const b of [...blocks].sort((x, y) => x.start - y.start || y.end - x.end)) {
    if (b.start >= runEnd) close();
    const free = ends.findIndex((end) => end <= b.start);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = b.end;
    run.push(b.id);
    out.set(b.id, { lane, lanes: 1 });
    runEnd = run.length === 1 ? b.end : Math.max(runEnd, b.end);
  }
  close();
  return out;
}

/** The week holding `date`, from the user's week start: due tasks, events and placed sessions of each day. */
export function calendarWeek(snap: Snapshot, date: DateKey, today: DateKey): WeekPage {
  const first = weekStartOf(date, snap.settings.weekStart);
  const win = dayWindow(snap.settings.dayEndMinute);
  const byId = new Map(allEvents(snap).map((e) => [e.id, e]));
  const open = snap.tasks.filter((t) => !t.closed).sort(byDue);
  let from = 8 * 60;
  let to = 20 * 60;
  const days = Array.from({ length: 7 }, (_, i): WeekDay => {
    const day = addDays(first, i);
    // An event that runs across the end of the day is cut there; the next day shows the rest.
    const events = eventsInDay(snap, day).map((e) => ({ ...e, start: Math.max(e.start, win.from), end: Math.min(e.end, win.to) }));
    const sessions = sessionsInDay(snap, day, today).filter((b) => b.state !== "dropped");
    const lanes = lanesOf([...events, ...sessions.map((b) => ({ id: b.sessionId, start: b.start, end: b.end }))]);
    for (const b of [...events, ...sessions]) {
      from = Math.min(from, b.start);
      to = Math.max(to, b.end);
    }
    return {
      date: day,
      isToday: day === today,
      dues: open.filter((t) => t.dueDate === day).map((task) => ({ task, color: categoryColor(task.categoryIds, snap.categories) })),
      events: events.map((e) => ({ ...e, ...lanes.get(e.id)!, event: byId.get(e.eventId)! })),
      sessions: sessions.map((b) => ({ ...b, ...lanes.get(b.sessionId)! })),
    };
  });
  return { days, from: Math.floor(from / 60) * 60, to: Math.ceil(to / 60) * 60 };
}

/** "Dec 7 – 13, 2026" */
export const weekTitle = (first: DateKey): string => {
  const at = (key: DateKey) => new Date(`${key}T00:00:00Z`);
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).formatRange(at(first), at(addDays(first, 6)));
};
