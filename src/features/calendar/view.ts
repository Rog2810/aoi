import type { CalendarEvent, DateKey, Task } from "@/core/model";
import type { Snapshot } from "@/core/snapshot";
import { calendarMonth, taskSpan, type CalendarCell } from "@/features/home/view";
import { byDue } from "@/features/tasks/view";
import  { occursOn } from "@/lib/events";
import { categoryColor } from "@/ui/categories";



export interface DayEvent { event: CalendarEvent; color: string }
export interface CalendarDay extends CalendarCell { events: DayEvent[] }

export interface DayDetail {
  overdue: Task[];
  events: CalendarEvent[];
  due: Task[];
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

export function dayDetail(snap: Snapshot, date: DateKey, today: DateKey): DayDetail {
  const dayEnd = snap.settings.dayEndMinute;
  const open = snap.tasks
    .filter((t) => !t.closed)
    .sort(byDue);
  const through = open.filter((t) => {
    const span = taskSpan(t, dayEnd)
    return span.from <= date && date <= span.to;
  });
  return {
    overdue: date === today ? open.filter((t) => (t.dueDate < today)) : [],
    events: eventsOn(snap, date),
    due: through.filter((t) => (t.dueDate === date)),
    running: through.filter((t) => (t.dueDate !== date)),
  };
}
