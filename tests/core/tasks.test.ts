import { describe, expect, it } from "vitest";
import { startTimer } from "../../src/core/commands/timer";
import { addTaskSession, completeTask, createTask, reopenTask, splitEstimate, updateTask, type TaskInput } from "../../src/core/commands/tasks";
import { estimateMinutes, sessionsOf } from "../../src/core/derive";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { at, err, ok, session, slot, task } from "./helpers";

const input = (extra: Partial<TaskInput> = {}): TaskInput => ({ title: "Lab report", dueDate: "2026-12-10", estimateMinutes: 180, preferredSessionMinutes: 45, categoryIds: [], tagIds: [], ...extra });

describe("splitEstimate", () => {
  it("cuts an estimate into preferred lengths, the last taking the remainder", () => {
    expect(splitEstimate(180, 45)).toEqual([45, 45, 45, 45]);
    expect(splitEstimate(100, 45)).toEqual([45, 55]); // a 10-minute remainder joins the session before it
    expect(splitEstimate(105, 45)).toEqual([45, 45, 15]);
    expect(splitEstimate(60)).toEqual([60]);
    expect(splitEstimate(20, 45)).toEqual([20]);
  });
});

describe("createTask", () => {
  it("creates the task and its waiting sessions", () => {
    const s = ok(emptySnapshot(), createTask, input());
    expect(s.tasks).toHaveLength(1);
    const own = sessionsOf(s.tasks[0].id, s.sessions);
    expect(own.map((x) => [x.seq, x.plannedMinutes])).toEqual([[1, 45], [2, 45], [3, 45], [4, 45]]);
    expect(estimateMinutes(own)).toBe(180);
  });
  it("rejects bad input with a message per field", () => {
    const r = err(emptySnapshot(), createTask, input({ title: " ", estimateMinutes: 0, categoryIds: ["a", "b", "c"] }));
    expect(Object.keys(r.fields ?? {}).sort()).toEqual(["categoryIds", "estimateMinutes", "title"]);
  });
  it("does not allow a subtask of a subtask", () => {
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("p"), task("child", { parentId: "p" })] };
    expect(err(snap, createTask, input({ parentId: "child" })).fields?.parentId).toBeDefined();
  });
});

describe("addTaskSession", () => {
  it("adds a waiting session numbered after the others, raising the estimate", () => {
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("t")], sessions: [session("a", "t", 1), session("b", "t", 2)] };
    const s = ok(snap, addTaskSession, { taskId: "t", minutes: 25 });
    const added = s.sessions.find((x) => x.id === "id1")!;
    expect(added.seq).toBe(3);
    expect(estimateMinutes(sessionsOf("t", s.sessions))).toBe(85);
  });
  it("refuses sessions under 15 minutes", () => {
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("t")] };
    expect(err(snap, addTaskSession, { taskId: "t", minutes: 10 }).error).toMatch(/15/);
    expect(err(snap, createTask, input({ estimateMinutes: 10 })).fields?.estimateMinutes).toMatch(/15/);
  });
});

describe("completing and reopening a task", () => {
  const snap: Snapshot = {
    ...emptySnapshot(),
    tasks: [task("t")],
    sessions: [
      session("finished", "t", 1, { closed: { at: "2026-11-30T10:00:00.000Z", day: "2026-11-30", minutes: 30, by: "user" } }),
      session("partial", "t", 2, { workedMinutes: 12 }),
      session("planned", "t", 3),
      session("waiting", "t", 4),
    ],
    slots: [slot("partial", "2026-12-01", 600, 630), slot("planned", "2026-12-01", 900, 930)],
    timer: { id: "timer", sessionId: "partial", runningSince: null, bankedSeconds: 720, lastActiveAt: "2026-12-01T10:12:00.000Z" },
  };

  it("closes leftover sessions, frees their slots and clears the timer", () => {
    const s = ok(snap, completeTask, { taskId: "t" }, at("16:00"));
    expect(s.tasks[0].closed).toMatchObject({ kind: "completed", day: "2026-12-01" });
    const by = (id: string) => s.sessions.find((x) => x.id === id)!.closed;
    expect(by("finished")).toMatchObject({ by: "user", minutes: 30 }); // untouched
    expect(by("partial")).toMatchObject({ by: "task", minutes: 12 });
    expect(by("planned")).toMatchObject({ by: "task", minutes: 0 });
    expect(by("waiting")).toMatchObject({ by: "task", minutes: 0 });
    expect(s.slots).toHaveLength(0);
    expect(s.timer.sessionId).toBeNull();
  });

  it("dates a completion at 1 AM to the day before (day ends at 4 AM)", () => {
    const s = ok(snap, completeTask, { taskId: "t" }, at("01:00", "2026-12-02"));
    expect(s.tasks[0].closed?.day).toBe("2026-12-01");
  });

  it("reopening brings back exactly the sessions closed with it", () => {
    const closed = ok(snap, completeTask, { taskId: "t" }, at("16:00"));
    const s = ok(closed, reopenTask, { taskId: "t" }, at("16:05"));
    expect(s.tasks[0].closed).toBeUndefined();
    const open = s.sessions.filter((x) => !x.closed).map((x) => x.id).sort();
    expect(open).toEqual(["partial", "planned", "waiting"]);
    expect(s.sessions.find((x) => x.id === "partial")!.workedMinutes).toBe(12);
  });

  it("keeps the time on a clock that is still running, also after reopening", () => {
    let s: Snapshot = { ...emptySnapshot(), tasks: [task("t")], sessions: [session("a", "t", 1, { plannedMinutes: 60 })] };
    s = ok(s, startTimer, { sessionId: "a" }, at("10:00"));
    s = ok(s, completeTask, { taskId: "t" }, at("10:40"));
    expect(s.sessions[0].closed).toMatchObject({ by: "task", minutes: 40 });
    expect(s.timer).toMatchObject({ sessionId: null, runningSince: null, bankedSeconds: 0 });
    s = ok(s, reopenTask, { taskId: "t" }, at("10:41"));
    expect(s.sessions[0]).toMatchObject({ workedMinutes: 40, closed: undefined });
  });

  it("refuses to complete a task twice", () => {
    const closed = ok(snap, completeTask, { taskId: "t" });
    expect(err(closed, completeTask, { taskId: "t" }).error).toMatch(/already closed/);
  });
});

describe("editing a task", () => {
  const base = { ...emptySnapshot(), tasks: [task("t", { title: "Old", typeId: "x" })], taskTypes: [], categories: [], tags: [] };
  it("changes name, due date and time, type, categories and tags", () => {
    const s = ok(base, updateTask, { taskId: "t", title: " New ", dueDate: "2026-12-20", dueTime: "17:30", typeId: undefined, categoryIds: [], tagIds: [] });
    expect(s.tasks[0]).toMatchObject({ title: "New", dueDate: "2026-12-20", dueTime: "17:30" });
    expect(s.tasks[0].typeId).toBeUndefined();
    expect(s.tasks[0].rev).toBe(2);
  });
  it("checks the edited fields only", () => {
    const r = err(base, updateTask, { taskId: "t", title: " ", dueDate: "nope", dueTime: "25:00", categoryIds: ["missing"], tagIds: [] });
    expect(Object.keys(r.fields ?? {}).sort()).toEqual(["categoryIds", "dueDate", "dueTime", "title"]);
    expect(err(base, updateTask, { taskId: "gone", title: "x", dueDate: "2026-12-20", categoryIds: [], tagIds: [] }).error).toMatch(/no longer/);
  });
});
