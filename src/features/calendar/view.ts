/** What the Calendar page shows, worked out from the snapshot. Pure functions, so they are easy to test. */
import type { CalendarEvent, DateKey, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { calendarMonth, monthStart, shiftMonth, taskSpan, type CalendarCell } from "@/features/home/view";
import { byDue } from "@/features/tasks/view";
import { addDays } from "@/lib/dates";
import { occursOn } from "@/lib/events";
import { categoryColor } from "@/ui/categories";

export interface DayEvent { event: CalendarEvent; color: string }
/** A Home calendar day plus its events. */
export interface CalendarDay extends CalendarCell { events: DayEvent[] }

export interface DayDetail {
  /** Only filled in for today. */
  overdue: Task[];
  events: CalendarEvent[];
  due: Task[];
  /** Running through the day, but not due on it. */
  running: Task[];
}

/** The events that happen on this date, earliest first. */
export function eventsOn(snap: Snapshot, date: DateKey): CalendarEvent[] {
  return snap.events
    .filter((e) => occursOn(e, date))
    .sort((a, b) => a.startMinute - b.startMinute);
}

/** The Home calendar's six weeks, with each day's events added. */
export function calendarPage(snap: Snapshot, month: string, today: DateKey): CalendarDay[][] {
  return calendarMonth(snap, month, today).map((week) =>
    week.map((cell) => ({
      ...cell,
      events: eventsOn(snap, cell.date).map((event) => ({ event, color: categoryColor(event.categoryIds, snap.categories) })),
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
    due: through.filter((t) => (t.dueDate === date)),
    running: through.filter((t) => (t.dueDate !== date)),
  };
}

/** Open tasks due in the month, and how many times an event happens in it. */
export function monthCounts(snap: Snapshot, month: string): { due: number; events: number } {
  let events = 0;
  for (let d = monthStart(month); d.slice(0, 7) === month; d = addDays(d, 1)) events += snap.events.filter((e) => occursOn(e, d)).length;
  return { due: snap.tasks.filter((t) => !t.closed && t.dueDate.slice(0, 7) === month).length, events };
}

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
