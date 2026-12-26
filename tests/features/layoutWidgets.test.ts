import { describe, expect, it } from "vitest";
import { createTask, deleteTask, updateTask } from "../../src/core/commands/tasks";
import { scheduleSession } from "../../src/core/commands/schedule";
import type { CalendarEvent, Project } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { canUndoAdd, categoryWeek, doneToday, projectRows, toSchedule, weekAhead } from "../../src/features/layouts/widgets/view";
import { ok, session, slot, task } from "../core/helpers";

const today = "2026-12-01"; // a Tuesday; the week starts on Monday
const noon = 720;
const stamp = { createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1 };
const ev = (id: string, date: string, start: number, end: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, ...stamp, title: id, date, startMinute: start, endMinute: end, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});
const project = (id: string, extra: Partial<Project> = {}): Project => ({ id, ...stamp, title: id, categoryIds: [], tagIds: [], status: "active", ...extra });
const closed = (minutes: number, day = today, by: "user" | "task" = "user") => ({ closed: { at: `${day}T10:00:00.000Z`, day, minutes, by }, workedMinutes: minutes });
const snapOf = (x: Partial<Snapshot>): Snapshot => ({ ...emptySnapshot(), ...x });

describe("to schedule", () => {
  it("adds up each task's waiting sessions, soonest due first, and offers the first one", () => {
    const s = snapOf({
      tasks: [task("lab", { dueDate: "2026-12-05" }), task("essay", { dueDate: "2026-12-03" }), task("placed")],
      sessions: [session("a", "lab", 1), session("b", "lab", 2, { plannedMinutes: 45 }), session("c", "essay", 1), session("d", "placed", 1)],
      slots: [slot("d", today, 800, 830)],
    });
    expect(toSchedule(s, today).map((r) => [r.task.id, r.sessions, r.minutes, r.next.title])).toEqual([["essay", 1, 30, "essay, session 1"], ["lab", 2, 75, "lab, session 1"]]);
  });
});

describe("week ahead", () => {
  it("counts sessions, events and what is due, and leaves out what is over today", () => {
    const s = snapOf({
      tasks: [task("t", { dueDate: "2026-12-03" }), task("done", { dueDate: "2026-12-03", closed: { at: "", day: today, kind: "completed" } }), task("later", { dueDate: "2026-12-08" })],
      sessions: [session("past", "t", 1), session("next", "t", 2), session("did", "t", 3, closed(30)), session("wed", "t", 4, { plannedMinutes: 60 })],
      slots: [slot("past", today, 600, 630), slot("next", today, 800, 830), slot("did", today, 840, 870), slot("wed", "2026-12-02", 600, 660)],
      events: [ev("Lecture", today, 540, 630), ev("Standup", today, 930, 960, { recurrence: "daily" })],
    });
    const days = weekAhead(s, today, noon);
    expect(days).toHaveLength(7);
    expect(days.slice(0, 2).map((d) => [d.sessions, d.events])).toEqual([[30, 30], [60, 30]]);
    expect(days.map((d) => d.due.map((x) => x.task.id))).toEqual([[], [], ["t"], [], [], [], []]);
  });
  it("cuts an event off where the user's day ends", () => {
    const days = weekAhead(snapOf({ events: [ev("Night", "2026-12-03", 180, 300)] }), today, noon); // 3:00 to 5:00, and the day ends at 4:00
    expect(days.slice(0, 3).map((d) => d.events)).toEqual([0, 60, 60]);
  });
});

describe("projects", () => {
  it("shows the week's time and the next planned session", () => {
    const own = (id: string, seq: number, extra = {}) => session(id, "app", seq, { ownerType: "project", ...extra });
    const s = snapOf({
      projects: [project("app", { weeklyTargetMinutes: 120 }), project("old", { status: "archived" }), project("guitar")],
      sessions: [own("a", 1, closed(50)), own("b", 2), own("c", 3), own("d", 4)],
      slots: [slot("a", today, 500, 550), slot("b", today, 600, 660), slot("c", "2026-12-04", 600, 660), slot("d", "2026-12-02", 900, 960)],
    });
    expect(projectRows(s, today, noon).map((p) => [p.project.id, p.weekMinutes, p.target, p.planned])).toEqual([
      ["app", 50, 120, { date: "2026-12-02", start: 900 }],
      ["guitar", 0, undefined, null],
    ]);
  });
});

describe("done today", () => {
  const s = snapOf({
    tasks: [
      task("email", { closed: { at: "2026-12-01T09:00:00.000Z", day: today, kind: "completed" } }),
      task("cancelled", { closed: { at: "2026-12-01T09:00:00.000Z", day: today, kind: "cancelled" } }),
      task("yesterday", { closed: { at: "2026-11-30T09:00:00.000Z", day: "2026-11-30", kind: "completed" } }),
      task("lab"),
    ],
    projects: [project("app")],
    sessions: [
      session("e", "email", 1, closed(15)),
      session("l1", "lab", 1, closed(45)), session("l2", "lab", 2, { workedMinutes: 20, workedByDay: { "2026-11-30": 10, [today]: 10 } }), session("l3", "lab", 3), session("l4", "lab", 4),
      session("p", "app", 1, { ownerType: "project", ...closed(60) }),
      session("y", "yesterday", 1, closed(30, "2026-11-30")),
    ],
    slots: [slot("l3", today, 600, 630), slot("l4", today, 900, 930)],
  });
  it("splits today's work into completed and worked on, counting only today's minutes", () => {
    const d = doneToday(s, today, noon);
    expect(d.completed.map((r) => [r.owner.id, r.minutes])).toEqual([["email", 15]]);
    expect(d.worked.map((r) => [r.owner.id, r.minutes, r.sessions, r.left])).toEqual([["app", 60, 1, 0], ["lab", 55, 2, 3]]);
    expect(d.minutes).toBe(130);
  });
  it("lists sessions whose time went by, and counts them as planned", () => {
    const d = doneToday(s, today, noon);
    expect(d.missed.map((b) => b.sessionId)).toEqual(["l3"]);
    expect([d.finished, d.planned]).toEqual([3, 5]);
  });
  it("lists a task completed without any time on it", () => {
    const d = doneToday(snapOf({ tasks: [task("quick", { closed: { at: "", day: today, kind: "completed" } })] }), today, noon);
    expect(d.completed.map((r) => [r.owner.title, r.minutes, r.sessions])).toEqual([["quick", 0, 0]]);
  });
});

describe("time by category", () => {
  it("lists this week's categories by time, and last week's total", () => {
    const cat = (id: string, order: number) => ({ id, ...stamp, name: id, color: "slate" as const, order });
    const s = snapOf({
      categories: [cat("work", 1), cat("school", 2), cat("unused", 3)],
      tasks: [task("a", { categoryIds: ["school"] }), task("b", { categoryIds: ["work"] }), task("c")],
      sessions: [session("1", "a", 1, closed(60)), session("2", "b", 1, closed(20)), session("3", "c", 1, closed(5)), session("4", "a", 2, closed(90, "2026-11-29"))],
    });
    expect(categoryWeek(s, today)).toEqual({ times: [{ id: "school", minutes: 60 }, { id: "work", minutes: 20 }, { id: "", minutes: 5 }], total: 85, lastWeek: 90 });
  });
});

describe("quick add", () => {
  const add = (s: Snapshot) => ok(s, createTask, { title: "Buy milk", dueDate: today, estimateMinutes: 60, categoryIds: [], tagIds: [] });
  const s = add(emptySnapshot());
  const id = s.tasks[0].id;
  it("offers Undo while nothing has happened to the task", () => {
    expect(canUndoAdd(s, [id]).map((t) => t.title)).toEqual(["Buy milk"]);
    expect(canUndoAdd(ok(s, deleteTask, { taskId: id }), [id])).toEqual([]);
  });
  it("stops offering it once the task was edited or scheduled", () => {
    const edited = ok(s, updateTask, { taskId: id, title: "Buy oat milk", dueDate: today, estimateMinutes: 60, categoryIds: [], tagIds: [] });
    expect(canUndoAdd(edited, [id])).toEqual([]);
    expect(canUndoAdd(ok(s, scheduleSession, { sessionId: s.sessions[0].id, date: "2026-12-02", startMinute: 600 }), [id])).toEqual([]);
  });
});
