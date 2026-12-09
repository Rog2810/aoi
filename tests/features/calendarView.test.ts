import { describe, expect, it } from "vitest";
import type {CalendarEvent } from "../../src/core/model";
import {emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { calendarPage, dayDetail, eventsOn } from "../../src/features/calendar/view";
import { task } from "../core/helpers";

const today = "2026-12-08"; // a Tuesday
/** Noon local time on a date, for a task's createdAt. */
const made = (date: string) => new Date(`${date}T12:00:00`).toISOString();
const stamp = { createdAt: made("2026-11-01"), updatedAt: made("2026-11-01"), rev: 1}
/** An event that happens once, today 09:00-10:00, unless `extra` says otherwise. */
const event = (id: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, ...stamp, title: id, date: today, startMinute: 540, endMinute: 600,
  recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});
/** An empty snapshot with just the parts a test fills in. */
const snap = (parts: Partial<Snapshot>): Snapshot => ({ ...emptySnapshot(), ...parts });

describe("events on a day", () => {
  it("lists a day's events earliest first", () => {
    const s = snap({ events: [event("lunch", { startMinute: 720, endMinute: 780 }), event("morning")] });
    expect(eventsOn(s, today).map((e) => e.id)).toEqual(["morning", "lunch"]);
  });

  it("puts a weekly event on its weekday only, and stops it after its end date", () => {
    const s = snap({ events: [event("lab", { date: "2026-12-01", recurrence: "weekly", repeatUntil: "2026-12-15"}) ]});
    const days = calendarPage(s, "2026-12", today).flat().filter((d) => d.events.length > 0).map((d) => d.date);
    expect(days).toEqual(["2026-12-01", "2026-12-08", "2026-12-15"]);
  });
});

describe("day detail", () => {
  it("splits tasks into due and running, and leaves closed ones out", () => {
    const s = snap({
      tasks: [
        task("due", { createdAt: made("2026-12-01"), dueDate: today}),
        task("running", { createdAt: made("2026-12-01"), dueDate: "2026-12-12"}),
        task("done", { createdAt: made("2026-12-01"), dueDate: today, closed: { at: "", day: today, kind: "completed"} }),
      ],
    });
    const d = dayDetail(s, today, today);
    expect(d.due.map((t) => t.id)).toEqual(["due"]);
    expect(d.running.map((t) => t.id)).toEqual(["running"]);
  });

  it("shows overdue tasks on today only", () => {
    const s = snap({ tasks: [task("late", {createdAt: made("2026-11-25"), dueDate: "2026-12-05" })] });
    expect(dayDetail(s, today, today).overdue.map((t) => t.id)).toEqual(["late"]);
    expect(dayDetail(s, "2026-12-09", today).overdue).toEqual([]);
  });
});
