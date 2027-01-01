import { describe, expect, it } from "vitest";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import type { ReactElement } from "react";
import { widgetById, type Widget } from "../../src/features/home/widgets";
import { agendaDay, attention, calendarMonth, calendarUrl, monthInUrl, reminderCards, shiftMonth, taskSpan, todayRange, upcomingEvents, weekdayNames } from "../../src/features/home/view";
import { at, session, slot, task } from "../core/helpers";

const today = "2026-12-01";
const stamp = { createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-20T12:00:00.000Z", rev: 1 };

describe("month calendar", () => {
  it("links to its month on the Calendar page, and ignores a query that isn't a month", () => {
    expect(monthInUrl(new URL(calendarUrl("2027-03"), "http://aoi").search)).toBe("2027-03");
    for (const q of ["", "?month=", "?month=2027-13", "?month=march"]) expect(monthInUrl(q)).toBeNull();
  });

  it("six weeks from the week start, with open tasks spanning creation to due date", () => {
    const s: Snapshot = {
      ...emptySnapshot(),
      tasks: [
        task("a", { createdAt: new Date(2026, 10, 30, 12).toISOString(), dueDate: "2026-12-03" }),
        task("b", { createdAt: new Date(2026, 11, 2, 12).toISOString(), dueDate: "2026-12-02" }),
        task("done", { dueDate: "2026-12-02", closed: { at: "", day: today, kind: "completed" } }),
      ],
    };
    const weeks = calendarMonth(s, "2026-12", today);
    expect(weeks).toHaveLength(6);
    expect(weeks[0][0].date).toBe("2026-11-30"); // Monday
    const cell = (d: string) => weeks.flat().find((c) => c.date === d)!;
    expect(cell("2026-11-30")).toMatchObject({ inMonth: false, level: 1 });
    expect(cell("2026-11-30").spans.map((x) => x.taskId)).toEqual(["a"]);
    expect(cell("2026-12-02").spans.map((x) => x.taskId)).toEqual(["b", "a"]); // soonest due first; completed left out
    expect(cell("2026-12-02").dues.map((x) => x.taskId)).toEqual(["b"]);
    expect(cell(today).isToday).toBe(true);
    expect(cell("2026-12-04").level).toBe(0);
  });
  it("starts a task's line and shading on its start date instead of the day it was made", () => {
    const createdAt = new Date(2026, 11, 2, 12).toISOString();
    const s: Snapshot = { ...emptySnapshot(), tasks: [task("later", { createdAt, startDate: "2026-12-07", dueDate: "2026-12-09" }), task("earlier", { createdAt, startDate: "2026-12-01", dueDate: "2026-12-03" })] };
    const days = calendarMonth(s, "2026-12", today).flat();
    const daysOf = (id: string) => days.filter((c) => c.spans.some((x) => x.taskId === id)).map((c) => c.date);
    expect(daysOf("later")).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(daysOf("earlier")).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(days.filter((c) => c.level > 0).map((c) => c.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-07", "2026-12-08", "2026-12-09"]);
  });
  it("never starts a line after the due date", () => {
    expect(taskSpan(task("t", { startDate: "2026-12-20", dueDate: "2026-12-10" }), 240)).toEqual({ from: "2026-12-10", to: "2026-12-10" });
  });
  it("orders a day's tasks like the agenda: due date, due time, then title (not creation order)", () => {
    const made = (h: number) => new Date(2026, 10, 25, h).toISOString();
    const s: Snapshot = {
      ...emptySnapshot(),
      tasks: [task("zebra", { title: "Zebra", createdAt: made(1), dueDate: "2026-12-04" }), task("apple", { title: "Apple", createdAt: made(2), dueDate: "2026-12-04" }), task("timed", { title: "Moon", createdAt: made(3), dueDate: "2026-12-04", dueTime: "09:00" })],
    };
    const cell = calendarMonth(s, "2026-12", today).flat().find((c) => c.date === "2026-12-04")!;
    expect(cell.dues.map((x) => x.taskId)).toEqual(["timed", "apple", "zebra"]);
  });
  it("starts on Sunday when the week does", () => {
    const s = { ...emptySnapshot(), settings: { ...emptySnapshot().settings, weekStart: 0 as const } };
    expect(calendarMonth(s, "2026-12", today)[0][0].date).toBe("2026-11-29");
    expect(weekdayNames(0)[0]).toMatch(/^Sun/);
    expect(weekdayNames(1)[0]).toMatch(/^Mon/);
  });
  it("moves between months across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
});

describe("agenda events", () => {
  const e = (id: string, extra: object) => ({ id, ...stamp, title: id, date: today, startMinute: 540, endMinute: 600, recurrence: "never" as const, overlapPolicy: "exclusive" as const, categoryIds: [], tagIds: [], ...extra });
  it("lists what's coming in order, without today's finished ones", () => {
    const s: Snapshot = { ...emptySnapshot(), events: [e("weekly", { recurrence: "weekly", startMinute: 900, endMinute: 960, repeatUntil: "2026-12-08" }), e("past", {}), e("later", { date: "2026-12-03" })] };
    expect(upcomingEvents(s, today, 720, 10).map((x) => x.key)).toEqual(["weekly@2026-12-01", "later@2026-12-03", "weekly@2026-12-08"]);
  });
  it("reaches events however far ahead they are", () => {
    const s: Snapshot = { ...emptySnapshot(), events: [e("trip", { date: "2028-06-10" })] };
    expect(upcomingEvents(s, today, 720, 10).map((x) => x.key)).toEqual(["trip@2028-06-10"]);
  });
  it("stops at the count for events that repeat forever, also when today's has ended", () => {
    const s: Snapshot = { ...emptySnapshot(), events: [e("daily", { recurrence: "daily" })] };
    expect(upcomingEvents(s, today, 720, 3).map((x) => x.date)).toEqual(["2026-12-02", "2026-12-03", "2026-12-04"]);
  });
  it("names the year only for days about a year away or more", () => {
    expect(agendaDay("2027-01-05", today)).not.toContain("2027");
    expect(agendaDay("2027-12-02", today)).toContain("2027");
  });
});

describe("agenda widget", () => {
  it("after midnight, counts the time from the start of the user's day", () => {
    const nothing = () => {};
    const props: Parameters<Widget["render"]>[0] = {
      snap: emptySnapshot(), today, now: at("01:00", "2026-12-02"), selected: null, selectedEvent: null, selectedAssignment: null, onOpenAssignment: () => {}, onSchedule: () => {}, active: null,
      onOpen: nothing, onOpenEvent: nothing, onHover: nothing, onToggle: nothing, onError: nothing,
    };
    const agenda = widgetById("agenda")!.render(props) as ReactElement<{ nowMinute: number }>;
    expect(agenda.props.nowMinute).toBe(25 * 60); // 1 AM, still Dec 1
  });
});

describe("today's timebox range", () => {
  it("defaults to 07:00–23:00 and stretches to whole hours around anything outside", () => {
    expect(todayRange(emptySnapshot(), today, at("12:00"))).toEqual({ from: 420, to: 1380 });
    const s: Snapshot = { ...emptySnapshot(), tasks: [task("t")], sessions: [session("a", "t", 1)], slots: [slot("a", today, 390, 420), slot("x", today, 1400, 1450)] };
    s.sessions.push(session("x", "t", 2));
    expect(todayRange(s, today, at("12:00"))).toEqual({ from: 360, to: 1500 });
  });
});

describe("reminders and attention", () => {
  const r = (id: string, last: string, everyDays: number) => ({ id, ...stamp, title: id, lastDoneDay: last, everyDays });
  const s: Snapshot = {
    ...emptySnapshot(),
    reminders: [r("ok", "2026-11-28", 7), r("due", "2026-11-24", 7), r("late", "2026-10-30", 30), r("fresh", today, 3)],
    tasks: [task("t1", { dueDate: today }), task("t2", { dueDate: "2026-11-30" }), task("t3", { dueDate: "2026-11-29", closed: { at: "", day: today, kind: "completed" } })],
  };
  it("a reminder is due on its interval day and overdue after it; most overdue first", () => {
    expect(reminderCards(s, today).map((c) => [c.reminder.id, c.days, c.status, c.doneToday])).toEqual([
      ["late", 32, "overdue", false], ["due", 7, "due", false], ["fresh", 0, "ok", true], ["ok", 3, "ok", false],
    ]);
  });
  it("attention: open tasks and reminders overdue or due today, counted apart; closed tasks left out", () => {
    expect(attention(s, today)).toEqual({ overdue: { tasks: 1, reminders: 1 }, today: { tasks: 1, reminders: 1 } });
  });
});
