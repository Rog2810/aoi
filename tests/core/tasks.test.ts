import { describe, expect, it } from "vitest";
import { startTimer } from "../../src/core/commands/timer";
import {
  addTaskSessions, cancelTask, completeTask, createTask, deleteSession, deleteTask, reopenTask, restoreSession, updateTask, type TaskEdit, type TaskInput,
} from "../../src/core/commands/tasks";
import { estimateMinutes, plannedTotal, sessionsOf } from "../../src/core/derive";
import { splitEstimate } from "../../src/core/estimate";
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

describe("a task's start date", () => {
  const edit = (extra: Partial<TaskEdit> = {}): TaskEdit => ({ taskId: "t", title: "t", dueDate: "2026-12-10", categoryIds: [], tagIds: [], ...extra });
  const base: Snapshot = { ...emptySnapshot(), tasks: [task("t", { startDate: "2026-12-05" })] };

  it("is optional, and can be any day up to the due date, past ones too", () => {
    expect(ok(emptySnapshot(), createTask, input()).tasks[0].startDate).toBeUndefined();
    for (const startDate of ["2026-11-01", "2026-12-05", "2026-12-10"]) expect(ok(emptySnapshot(), createTask, input({ startDate })).tasks[0].startDate).toBe(startDate);
  });
  it("can't be after the due date, or a date that doesn't exist", () => {
    expect(err(emptySnapshot(), createTask, input({ startDate: "2026-12-11" })).fields).toEqual({ startDate: "Can't be after the due date." });
    expect(err(emptySnapshot(), createTask, input({ startDate: "2026-02-30" })).fields).toEqual({ startDate: "Choose a real date, or clear it." });
    expect(Object.keys(err(emptySnapshot(), createTask, input({ startDate: "2026-12-05", dueDate: "" })).fields!)).toEqual(["dueDate"]); // nothing to compare with yet
  });
  it("can be changed, and is cleared when left out", () => {
    expect(ok(base, updateTask, edit({ startDate: "2026-12-08" })).tasks[0].startDate).toBe("2026-12-08");
    expect(ok(base, updateTask, edit()).tasks[0].startDate).toBeUndefined();
  });
  it("stops the due date from being moved before it", () => {
    expect(Object.keys(err(base, updateTask, edit({ startDate: "2026-12-05", dueDate: "2026-12-04" })).fields!)).toEqual(["startDate"]);
  });
  it("doesn't stop work on the task before then", () => {
    const s = { ...base, sessions: [session("a", "t", 1)] };
    expect(ok(s, startTimer, { sessionId: "a" }).timer.sessionId).toBe("a");
    expect(ok(s, completeTask, { taskId: "t" }).tasks[0]).toMatchObject({ closed: { kind: "completed" }, startDate: "2026-12-05" });
  });
});

describe("addTaskSessions", () => {
  it("adds a waiting session numbered after the others, raising the estimate", () => {
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("t")], sessions: [session("a", "t", 1), session("b", "t", 2)] };
    const s = ok(snap, addTaskSessions, { taskId: "t", minutes: 25 });
    const added = s.sessions.find((x) => x.id === "id1")!;
    expect(added.seq).toBe(3);
    expect(estimateMinutes(sessionsOf("t", s.sessions))).toBe(85);
  });
  it("adds several at once, from 1 to 50", () => {
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("t")], sessions: [session("a", "t", 1)] };
    const s = ok(snap, addTaskSessions, { taskId: "t", minutes: 45, count: 10 });
    expect(sessionsOf("t", s.sessions).map((x) => x.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(estimateMinutes(sessionsOf("t", s.sessions))).toBe(30 + 450);
    for (const count of [0, 51, 1.5, NaN]) expect(err(snap, addTaskSessions, { taskId: "t", minutes: 45, count }).fields?.count).toBeDefined();
  });
  it("refuses sessions under 15 minutes", () => {
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("t")] };
    expect(err(snap, addTaskSessions, { taskId: "t", minutes: 10 }).error).toMatch(/15/);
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

describe("editing the rest of a task", () => {
  const edit = (extra: Partial<TaskEdit> = {}): TaskEdit => ({ taskId: "t", title: "t", dueDate: "2026-12-10", categoryIds: [], tagIds: [], ...extra });
  const project = { id: "p", createdAt: "", updatedAt: "", rev: 1, title: "P", categoryIds: [], tagIds: [], status: "active" as const };

  it("changes notes, project and parent, and clears them when left out", () => {
    const base: Snapshot = { ...emptySnapshot(), tasks: [task("t"), task("parent")], projects: [project] };
    const s = ok(base, updateTask, edit({ notes: " Chapter 3 ", projectId: "p", parentId: "parent" }));
    expect(s.tasks.find((t) => t.id === "t")).toMatchObject({ notes: "Chapter 3", projectId: "p", parentId: "parent" });
    const cleared = ok(s, updateTask, edit()).tasks.find((t) => t.id === "t")!;
    expect([cleared.notes, cleared.projectId, cleared.parentId]).toEqual([undefined, undefined, undefined]);
  });
  it("keeps a parent or project that has been closed since, but doesn't accept one as new", () => {
    const base: Snapshot = {
      ...emptySnapshot(),
      tasks: [task("t", { parentId: "shut", projectId: "old" }), task("other"), task("shut", { closed: { at: "x", day: "2026-11-30", kind: "completed" } })],
      projects: [{ ...project, id: "old", status: "archived" }],
    };
    expect(ok(base, updateTask, edit({ title: "New", parentId: "shut", projectId: "old" })).tasks[0].title).toBe("New");
    expect(Object.keys(err(base, updateTask, edit({ taskId: "other", parentId: "shut", projectId: "old" })).fields!).sort()).toEqual(["parentId", "projectId"]);
  });
  it("refuses itself as a parent, and any parent for a task that has subtasks", () => {
    const base: Snapshot = { ...emptySnapshot(), tasks: [task("t"), task("child", { parentId: "t" }), task("other")] };
    expect(err(base, updateTask, edit({ parentId: "t" })).fields?.parentId).toMatch(/its own/);
    expect(err(base, updateTask, edit({ parentId: "other" })).fields?.parentId).toMatch(/with subtasks/);
    expect(err(base, updateTask, edit({ taskId: "other", parentId: "child" })).fields?.parentId).toMatch(/subtask/);
  });
});

describe("changing the estimate", () => {
  const edit = (estimateMinutes: number, preferredSessionMinutes?: number): TaskEdit => ({ taskId: "t", title: "t", dueDate: "2026-12-10", categoryIds: [], tagIds: [], estimateMinutes, preferredSessionMinutes });
  /** A task whose sessions are all waiting. */
  const waiting = (lengths: number[], preferredSessionMinutes?: number): Snapshot => ({
    ...emptySnapshot(), tasks: [task("t", { preferredSessionMinutes })], sessions: lengths.map((plannedMinutes, i) => session(`s${i + 1}`, "t", i + 1, { plannedMinutes })),
  });
  const lengths = (s: Snapshot) => sessionsOf("t", s.sessions).sort((a, b) => a.seq - b.seq).map((x) => x.plannedMinutes);

  it("adds sessions of the preferred length", () => {
    expect(lengths(ok(waiting([45, 45], 45), updateTask, edit(180, 45)))).toEqual([45, 45, 45, 45]);
    expect(lengths(ok(waiting([45, 45], 45), updateTask, edit(100, 45)))).toEqual([45, 55]); // too little for a session of its own
  });
  it("lengthens the last session when there is no preferred length", () => {
    expect(lengths(ok(waiting([60]), updateTask, edit(90)))).toEqual([90]);
  });
  it("takes a lower estimate off the end, never leaving a piece under 15 minutes", () => {
    expect(lengths(ok(waiting([45, 45, 45], 45), updateTask, edit(75, 45)))).toEqual([45, 30]);
    expect(lengths(ok(waiting([45, 45, 45], 45), updateTask, edit(100, 45)))).toEqual([45, 55]);
    expect(lengths(ok(waiting([45, 45, 45], 45), updateTask, edit(45, 45)))).toEqual([45]);
  });
  it("cuts the waiting sessions again for a new session length", () => {
    const s = ok(waiting([180]), updateTask, edit(180, 60));
    expect(lengths(s)).toEqual([60, 60, 60]);
    expect(s.sessions.every((x) => x.defaultMinutes === undefined || x.defaultMinutes === x.plannedMinutes)).toBe(true);
    expect(lengths(ok(s, updateTask, edit(180)))).toEqual([180]);
  });
  it("leaves lengths set by hand alone when the estimate stays the same", () => {
    const base = waiting([20, 70], 45);
    expect(ok(base, updateTask, edit(90, 45)).sessions).toEqual(base.sessions);
  });

  const mixed: Snapshot = {
    ...emptySnapshot(),
    tasks: [task("t", { preferredSessionMinutes: 45 })],
    sessions: [
      session("done", "t", 1, { plannedMinutes: 45, workedMinutes: 30, closed: { at: "2026-11-30T10:00:00.000Z", day: "2026-11-30", minutes: 30, by: "user" } }),
      session("started", "t", 2, { plannedMinutes: 45, workedMinutes: 10 }),
      session("placed", "t", 3, { plannedMinutes: 45 }),
      session("waits", "t", 4, { plannedMinutes: 45 }),
    ],
    slots: [slot("placed", "2026-12-02", 600, 645)],
  };
  it("never touches finished, started or scheduled sessions", () => {
    const s = ok(mixed, updateTask, edit(120, 45)); // 30 done + 45 started + 45 placed
    expect(s.sessions.map((x) => x.id)).toEqual(["done", "started", "placed"]);
    expect(s.slots).toHaveLength(1);
    expect(err(mixed, updateTask, edit(119, 45)).fields?.estimateMinutes).toMatch(/120 min is already/);
    expect(err(mixed, updateTask, edit(130, 45)).fields?.estimateMinutes).toMatch(/Enter 120, or 135 or more/);
  });
  it("leaves the sessions of a closed task alone", () => {
    const closed = ok(mixed, completeTask, { taskId: "t" });
    const s = ok(closed, updateTask, edit(600, 60));
    expect(s.sessions).toEqual(closed.sessions);
  });
});

describe("deleting a session", () => {
  const snap: Snapshot = {
    ...emptySnapshot(),
    tasks: [task("t")],
    sessions: [session("a", "t", 1), session("b", "t", 2)],
    slots: [slot("a", "2026-12-01", 900, 930)],
  };
  it("frees its place and lowers the estimate, and undo brings both back", () => {
    const s = ok(snap, deleteSession, { sessionId: "a" });
    expect(s.sessions.map((x) => x.id)).toEqual(["b"]);
    expect(s.slots).toHaveLength(0);
    expect(estimateMinutes(sessionsOf("t", s.sessions))).toBe(30);
    const back = ok(s, restoreSession, { session: snap.sessions[0], slot: snap.slots[0] });
    expect(back.sessions).toHaveLength(2);
    expect(back.slots).toEqual(snap.slots);
  });
  it("comes back waiting when its place has been taken", () => {
    let s = ok(snap, deleteSession, { sessionId: "a" });
    s = { ...s, slots: [slot("b", "2026-12-01", 915, 945)] };
    expect(ok(s, restoreSession, { session: snap.sessions[0], slot: snap.slots[0] }).slots.map((x) => x.sessionId)).toEqual(["b"]);
  });
  it("clears the timer when it was on that session", () => {
    const running = ok(snap, startTimer, { sessionId: "a" }, at("10:00"));
    expect(ok(running, deleteSession, { sessionId: "a" }, at("10:20")).timer).toMatchObject({ sessionId: null, runningSince: null });
    expect(ok(running, deleteSession, { sessionId: "b" }, at("10:20")).timer.sessionId).toBe("a");
  });
});

describe("subtasks and their parent", () => {
  const snap: Snapshot = {
    ...emptySnapshot(),
    tasks: [task("p"), task("open", { parentId: "p" }), task("earlier", { parentId: "p", closed: { at: "2026-11-30T10:00:00.000Z", day: "2026-11-30", kind: "completed" } }), task("other")],
    sessions: [session("ps", "p", 1), session("os", "open", 1, { workedMinutes: 20 }), session("xs", "other", 1)],
    slots: [slot("os", "2026-12-01", 900, 930), slot("xs", "2026-12-01", 960, 990)],
    missed: [{ id: "m", createdAt: "", updatedAt: "", rev: 1, sessionId: "os", ownerType: "task", ownerId: "open", date: "2026-11-29", startMinute: 600, endMinute: 630, plannedMinutes: 30 }],
  };
  const state = (s: Snapshot) => Object.fromEntries(s.tasks.map((t) => [t.id, t.closed?.kind]));

  it("completes only the parent unless asked", () => {
    expect(state(ok(snap, completeTask, { taskId: "p" }))).toEqual({ p: "completed", open: undefined, earlier: "completed", other: undefined });
  });
  it("completes open subtasks along with it, and reopening brings back just those", () => {
    const s = ok(snap, completeTask, { taskId: "p", withSubtasks: true });
    expect(state(s)).toEqual({ p: "completed", open: "completed", earlier: "completed", other: undefined });
    expect(s.sessions.find((x) => x.id === "os")!.closed).toMatchObject({ by: "task", minutes: 20 });
    expect(s.slots.map((x) => x.sessionId)).toEqual(["xs"]);
    const back = ok(s, reopenTask, { taskId: "p" }, at("12:01"));
    expect(state(back)).toEqual({ p: undefined, open: undefined, earlier: "completed", other: undefined });
    expect(back.sessions.every((x) => !x.closed)).toBe(true);
  });
  it("cancels like completing: the time worked is kept", () => {
    const s = ok(snap, cancelTask, { taskId: "p", withSubtasks: true });
    expect(state(s)).toEqual({ p: "cancelled", open: "cancelled", earlier: "completed", other: undefined });
    expect(s.sessions.find((x) => x.id === "os")!.closed?.minutes).toBe(20);
    expect(state(ok(s, reopenTask, { taskId: "p" }))).toEqual(state(snap));
  });
  it("deletes a task with everything that belongs to it", () => {
    const s = ok(snap, deleteTask, { taskId: "p", withSubtasks: true });
    expect(s.tasks.map((t) => t.id)).toEqual(["other"]);
    expect(s.sessions.map((x) => x.id)).toEqual(["xs"]);
    expect(s.slots.map((x) => x.sessionId)).toEqual(["xs"]);
    expect(s.missed).toHaveLength(0);
  });
  it("can leave the subtasks as tasks of their own", () => {
    const s = ok(snap, deleteTask, { taskId: "p" });
    expect(s.tasks.map((t) => [t.id, t.parentId])).toEqual([["open", undefined], ["earlier", undefined], ["other", undefined]]);
    expect(s.sessions.map((x) => x.id)).toEqual(["os", "xs"]);
    expect(s.missed).toHaveLength(1);
  });
  it("clears the timer when it was on the deleted task", () => {
    const running = ok(snap, startTimer, { sessionId: "ps" }, at("10:00"));
    expect(ok(running, deleteTask, { taskId: "p" }, at("10:20")).timer.sessionId).toBeNull();
  });
});

describe("the estimate after finishing a session", () => {
  it("follows the real minutes, while the plan is kept for comparison", () => {
    const own = [
      session("early", "t", 1, { plannedMinutes: 60, workedMinutes: 25, closed: { at: "x", day: "2026-12-01", minutes: 25, by: "user" } }),
      session("next", "t", 2, { plannedMinutes: 60 }),
    ];
    expect(estimateMinutes(own)).toBe(85);
    expect(plannedTotal(own)).toBe(120);
  });
});
