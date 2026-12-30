import { describe, expect, it } from "vitest";
import type {CalendarEvent } from "../../src/core/model";
import {emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { calendarPage, calendarWeek, dayDetail, eventsOn, lanesOf, monthCounts, moveDay, weekCounts } from "../../src/features/calendar/view";
import { isDateKey } from "../../src/lib/dates";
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

  it("lists a task as running from its start date, not the day it was made", () => {
    const s = snap({ tasks: [task("t", { createdAt: made("2026-12-01"), startDate: "2026-12-10", dueDate: "2026-12-12" })] });
    const running = (date: string) => dayDetail(s, date, today).running.map((t) => t.id);
    expect([running(today), running("2026-12-09"), running("2026-12-10"), running("2026-12-11")]).toEqual([[], [], ["t"], ["t"]]);
    expect(dayDetail(s, "2026-12-12", today).due.map((t) => t.id)).toEqual(["t"]);
    expect(calendarPage(s, "2026-12", today).flat().filter((d) => d.level > 0).map((d) => d.date)).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);
  });

  it("shows overdue tasks on today only", () => {
    const s = snap({ tasks: [task("late", {createdAt: made("2026-11-25"), dueDate: "2026-12-05" })] });
    expect(dayDetail(s, today, today).overdue.map((t) => t.id)).toEqual(["late"]);
    expect(dayDetail(s, "2026-12-09", today).overdue).toEqual([]);
  });
});

describe("month counts", () => {
  it("counts open tasks due and every time an event happens", () => {
    const s = snap({
      tasks: [
        task("in", { dueDate: "2026-12-31" }),
        task("next month", { dueDate: "2027-01-01" }),
        task("done", { dueDate: today, closed: { at: "", day: today, kind: "completed" } }),
      ],
      events: [event("once"), event("lab", { date: "2026-12-01", recurrence: "weekly" })],
    });
    expect(monthCounts(s, "2026-12")).toEqual({ due: 1, events: 6 }); // lab on 1, 8, 15, 22, 29
  });
});

describe("moving with the keyboard", () => {
  it("moves by day and week, across months", () => {
    expect(moveDay("2026-12-31", "ArrowRight")).toBe("2027-01-01");
    expect(moveDay("2026-12-03", "ArrowUp")).toBe("2026-11-26");
    expect(moveDay(today, "a")).toBeNull();
  });

  it("moves by month, stopping at a shorter month's last day", () => {
    expect(moveDay(today, "PageUp")).toBe("2026-11-08");
    expect(moveDay("2027-01-31", "PageDown")).toBe("2027-02-28");
    expect(moveDay("2026-12-31", "PageDown")).toBe("2027-01-31");
  });
});

describe("dates from a web address", () => {
  it("accepts real dates only", () => {
    expect(isDateKey("2026-12-08")).toBe(true);
    for (const bad of ["2026-02-30", "2026-13-01", "tomorrow", ""]) expect(isDateKey(bad)).toBe(false);
  });
});

describe("seven days", () => {
  it("covers the week holding the day, from the user's week start", () => {
    const s = snap({});
    const dates = (weekStart: 0 | 1, date: string) => calendarWeek({ ...s, settings: { ...s.settings, weekStart } }, date, today).days.map((d) => d.date);
    expect(dates(1, "2026-12-13")).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(dates(0, "2026-12-13")[0]).toBe("2026-12-13");
  });

  it("puts events and open due tasks on their days", () => {
    const s = snap({
      events: [event("daily", { recurrence: "daily", repeatUntil: "2026-12-09" })],
      tasks: [task("due", { dueDate: "2026-12-10" }), task("done", { dueDate: "2026-12-10", closed: { at: "", day: today, kind: "completed" } })],
    });
    const { days } = calendarWeek(s, today, today);
    expect(days.filter((d) => d.events.length).map((d) => d.date)).toEqual(["2026-12-08", "2026-12-09"]);
    expect(days.flatMap((d) => d.dues.map((x) => [d.date, x.task.id]))).toEqual([["2026-12-10", "due"]]);
  });

  it("shows placed sessions, beside an event they overlap", () => {
    const s = snap({
      events: [event("study", { overlapPolicy: "allows-parallel-work" })],
      tasks: [task("t", { dueDate: "2026-12-12" })],
      sessions: [{ id: "s1", ...stamp, ownerType: "task", ownerId: "t", seq: 1, plannedMinutes: 30, workedMinutes: 0 }],
      slots: [{ id: "sl1", ...stamp, sessionId: "s1", date: today, startMinute: 570, endMinute: 600 }],
    });
    const day = calendarWeek(s, today, today).days[1];
    expect(day.events[0]).toMatchObject({ lane: 0, lanes: 2 });
    expect(day.sessions[0]).toMatchObject({ sessionId: "s1", lane: 1, lanes: 2 });
  });

  it("draws 08:00 to 20:00, stretched to whole hours around earlier and later events", () => {
    const hours = (...events: CalendarEvent[]) => { const w = calendarWeek(snap({ events }), today, today); return [w.from, w.to]; };
    expect(hours(event("e"))).toEqual([480, 1200]);
    expect(hours(event("early", { startMinute: 390, endMinute: 420 }), event("late", { startMinute: 1230, endMinute: 1290 }))).toEqual([360, 1320]);
  });

  it("keeps an event after midnight with the day before, and cuts one that crosses the day's end", () => {
    const s = snap({ events: [event("night", { startMinute: 60, endMinute: 120 }), event("dawn", { date: "2026-12-10", startMinute: 210, endMinute: 300 })] });
    const { days } = calendarWeek(s, today, today);
    expect(days.flatMap((d) => d.events.map((e) => [d.date, e.eventId, e.start, e.end]))).toEqual([
      ["2026-12-07", "night", 1500, 1560], ["2026-12-09", "dawn", 1650, 1680], ["2026-12-10", "dawn", 240, 300],
    ]);
  });

  it("shares the width only between blocks that overlap", () => {
    const lanes = lanesOf([{ id: "a", start: 0, end: 60 }, { id: "b", start: 30, end: 90 }, { id: "c", start: 60, end: 100 }, { id: "d", start: 100, end: 120 }]);
    expect(Object.fromEntries(lanes)).toEqual({ a: { lane: 0, lanes: 2 }, b: { lane: 1, lanes: 2 }, c: { lane: 0, lanes: 2 }, d: { lane: 0, lanes: 1 } });
  });

  it("counts the week across a change of month", () => {
    const s = snap({ tasks: [task("in", { dueDate: "2027-01-03" }), task("after", { dueDate: "2027-01-04" })], events: [event("daily", { recurrence: "daily" })] });
    expect(weekCounts(s, "2026-12-28")).toEqual({ due: 1, events: 7 });
  });
});
