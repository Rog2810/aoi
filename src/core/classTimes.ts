/**
 * When classes meet. A class stores its lectures, labs and tutorials; the events they stand for are worked out here,
 * so there is nothing to keep in step when the class is renamed, moved or deleted.
 */
import { addDays, daysBetween } from "../lib/dates";
import type { CalendarEvent, CategoryColor, ClassMeeting, DateKey, ID, SchoolClass } from "./model";
import type { Snapshot } from "./snapshot";

/** An event as every page shows it. One that comes from a class says which, and has the class's colour instead of a category's. */
export type ShownEvent = CalendarEvent & { fromClass?: { id: ID; color: CategoryColor; meetingId: ID } };

/** 0 is Sunday, like Date.getDay(). */
const weekdayOf = (date: DateKey): number => (((daysBetween("2023-01-01", date) % 7) + 7) % 7); // that was a Sunday

/** The first of these weekdays on or after `from`. */
const firstOn = (weekday: number, from: DateKey): DateKey => addDays(from, (weekday - weekdayOf(from) + 7) % 7);

/** "Chemistry lecture" */
export const meetingTitle = (className: string, m: Pick<ClassMeeting, "kind">): string => `${className} ${m.kind}`;

/** What decides when a class meets, saved or still being typed. */
export type ClassTimes = Pick<SchoolClass, "id" | "name" | "color" | "createdAt" | "updatedAt" | "rev" | "meetings" | "firstDay" | "lastDay" | "cancelled" | "attendance">;

/** A class's meetings as events that repeat weekly, from its first day to its last. Sessions can't be placed over them. */
export function classEvents(c: ClassTimes): ShownEvent[] {
  const { firstDay, lastDay } = c;
  if (!firstDay || !lastDay) return [];
  return (c.meetings ?? []).flatMap((m): ShownEvent[] => {
    const date = firstOn(m.weekday, firstDay);
    if (date > lastDay) return [];
    const cancelled = c.cancelled?.filter((x) => x.meetingId === m.id).map((x) => x.date);
    const attendance = c.attendance?.filter((x) => x.meetingId === m.id).map(({ date, how }) => ({ date, how }));
    return [{
      // The same id every time, on every device: Google Calendar knows an event by it.
      id: `${c.id}.${m.id}`, createdAt: c.createdAt, updatedAt: c.updatedAt, rev: c.rev,
      title: meetingTitle(c.name, m), place: m.place, date, startMinute: m.startMinute, endMinute: m.endMinute,
      recurrence: "weekly", repeatUntil: lastDay, cancelled, attendance, overlapPolicy: "exclusive", categoryIds: [], tagIds: [], fromClass: { id: c.id, color: c.color, meetingId: m.id },
    }];
  });
}

const built = new WeakMap<Snapshot, ShownEvent[]>();

/**
 * Every event there is: the user's own, and the times of their classes. Use this instead of `snap.events` for anything
 * about when the user is busy; `snap.events` has only the ones that can be edited. While Classes is hidden, so are its times.
 * Cached like `lookups`.
 */
export function allEvents(snap: Snapshot): ShownEvent[] {
  let all = built.get(snap);
  if (!all) {
    all = snap.settings.showClasses ? [...snap.events, ...snap.classes.flatMap(classEvents)] : snap.events;
    built.set(snap, all);
  }
  return all;
}
