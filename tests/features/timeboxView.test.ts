import { describe, expect, it } from "vitest";
import type { CalendarEvent, Project } from "../../src/core/model";
import { draftPlan } from "../../src/core/commands/draft";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { daySummary, eventsInDay, misfitRows, nowMinute, planDrop, projectCards, scheduledDays, sessionsInDay, waitingGroups, weekStartOf } from "../../src/features/timebox/view";
import { at, session, slot, task } from "../core/helpers";

const today = "2026-12-01";
const stamp = { createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1 };
const ev = (id: string, date: string, start: number, end: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, ...stamp, title: id, date, startMinute: start, endMinute: end, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});

const snap: Snapshot = {
  ...emptySnapshot(),
  tasks: [task("t", { title: "Lab", dueDate: "2026-12-05" }), task("u", { title: "Essay", dueDate: "2026-12-03" })],
  sessions: [session("a", "t", 1, { plannedMinutes: 45 }), session("b", "t", 2), session("c", "u", 1, { plannedMinutes: 60 })],
  slots: [slot("a", today, 660, 705), slot("c", "2026-12-02", 1410, 1470)],
  events: [ev("Lecture", today, 540, 630), ev("Group", today, 780, 840, { overlapPolicy: "allows-parallel-work" }), ev("Night", "2026-12-02", 30, 90)],
};

describe("day column", () => {
  it("includes the next morning's early events, shifted past midnight", () => {
    expect(eventsInDay(snap, today).map((e) => [e.title, e.start, e.end, e.parallel])).toEqual([
      ["Lecture", 540, 630, false],
      ["Group", 780, 840, true],
      ["Night", 1470, 1530, false],
    ]);
  });
  it("lists placed sessions with their state", () => {
    expect(sessionsInDay(snap, today, today).map((b) => [b.sessionId, b.start, b.state, b.movable])).toEqual([["a", 660, "scheduled", true]]);
  });
  it("finds now on today's column, including after midnight", () => {
    expect(nowMinute(today, today, new Date(2026, 11, 1, 15, 15))).toBe(915);
    expect(nowMinute(today, today, new Date(2026, 11, 2, 1, 0))).toBe(1500);
    expect(nowMinute("2026-12-02", today, new Date(2026, 11, 1, 15, 15))).toBeNull();
  });
  it("sums planned and free time left in the day", () => {
    const s = daySummary(snap, today, today, new Date(2026, 11, 1, 22, 0));
    expect(s.planned).toBe(45);
    expect(s.free).toBe(1680 - 1320 - 60); // 22:00 to 04:00, minus the Night event
  });
});

describe("planDrop", () => {
  const ctx = { snap, now: new Date(2026, 11, 1, 8, 0), newId: () => "x" };
  it("places it all when it fits", () => {
    expect(planDrop(ctx, today, { kind: "session", sessionId: "b", minutes: 30, worked: 0 }, 720)).toEqual({ ok: true, start: 720, end: 750, part: false, total: 30 });
  });
  it("offers the part that fits before the next thing", () => {
    // 60-min session dropped at 10:30: free until "a" at 11:00, so 30 fit
    expect(planDrop(ctx, today, { kind: "session", sessionId: "c", minutes: 60, worked: 0 }, 630)).toMatchObject({ ok: true, start: 630, end: 660, part: true, total: 60 });
  });
  it("refuses with a reason when not even part fits", () => {
    expect(planDrop(ctx, today, { kind: "session", sessionId: "b", minutes: 30, worked: 0 }, 560)).toMatchObject({ ok: false, problem: expect.stringMatching(/Lecture/) });
  });
  it("resizes from a fixed start", () => {
    expect(planDrop(ctx, today, { kind: "resize", sessionId: "a", start: 660, worked: 0 }, 760)).toMatchObject({ ok: true, start: 660, end: 760 });
    expect(planDrop(ctx, today, { kind: "resize", sessionId: "a", start: 660, worked: 0 }, 640)).toMatchObject({ ok: true, end: 675 }); // never shorter than 15 min
  });
});

describe("backlog", () => {
  it("groups waiting sessions by task, soonest due first", () => {
    const g = waitingGroups(snap, today);
    expect(g.map((x) => [x.task.id, x.rows.map((r) => r.sessionId)])).toEqual([["t", ["b"]]]);
    expect(g[0].dueText).toBe("Dec 5 · 4 days left");
  });
  it("still offers a task's sessions before its start date, and says when it starts", () => {
    const s = { ...snap, tasks: snap.tasks.map((t) => ({ ...t, startDate: "2026-12-03" })) };
    expect(waitingGroups(s, today).map((x) => [x.task.id, x.startsText])).toEqual([["t", "Starts Dec 3"]]);
    expect(waitingGroups(s, "2026-12-03")[0].startsText).toBeNull();
  });
  it("groups scheduled sessions by day", () => {
    expect(scheduledDays(snap, today).map((d) => [d.date, d.rows.map((r) => r.sessionId), d.minutes])).toEqual([
      [today, ["a"], 45],
      ["2026-12-02", ["c"], 60],
    ]);
  });
  it("counts a project's minutes this week", () => {
    const p: Project = { id: "p", ...stamp, title: "App", categoryIds: [], tagIds: [], status: "active", weeklyTargetMinutes: 240 };
    const closed = (day: string, minutes: number) => ({ at: `${day}T12:00:00.000Z`, day, minutes, by: "user" as const });
    const s: Snapshot = { ...emptySnapshot(), projects: [p], sessions: [
      session("p1", "p", 1, { ownerType: "project", closed: closed("2026-11-30", 50) }), // Monday this week
      session("p2", "p", 2, { ownerType: "project", closed: closed("2026-11-29", 70) }), // Sunday last week
    ] };
    expect(projectCards(s, today)[0]).toMatchObject({ weekMinutes: 50, next: 3, target: 240 });
    // Finished this week, but 40 of its 60 minutes were worked last Sunday.
    const carried = session("p3", "p", 3, { ownerType: "project", closed: closed("2026-11-30", 60), workedByDay: { "2026-11-29": 40, "2026-11-30": 20 } });
    expect(projectCards({ ...s, sessions: [...s.sessions, carried] }, today)[0].weekMinutes).toBe(70);
    expect(weekStartOf(today, 1)).toBe("2026-11-30");
    expect(weekStartOf(today, 0)).toBe("2026-11-29");
  });
  it("says which drafted sessions no longer fit, and when they were", () => {
    const [a, b] = snap.sessions;
    const drafted: Snapshot = { ...snap, draft: { id: "draft", startedAt: stamp.createdAt, sessions: [
      { session: a, slot: { date: today, startMinute: 720, endMinute: 765 }, base: { workedMinutes: 0, defaultMinutes: a.defaultMinutes } },
      { session: b, slot: { date: today, startMinute: 1470, endMinute: 1530 }, base: { workedMinutes: 0, defaultMinutes: b.defaultMinutes } },
    ] } };
    const plan = draftPlan({ snap: drafted, now: at("08:00", today), newId: () => "x" });
    const rows = misfitRows(plan, today);
    expect(rows.map((r) => [r.id, r.name, r.when, r.waits])).toEqual([["b", "Lab, session 2", "Today 00:30", true]]);
    expect(rows[0].problem).toMatch(/Night/);
  });
});
