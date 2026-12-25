import { describe, expect, it } from "vitest";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { lengthsText, parentChoices, projectChoices, sessionCount, sessionItems, startsText, taskBoard } from "../../src/features/tasks/view";
import { daysLeft } from "../../src/ui/format";
import { session, slot, task } from "../core/helpers";

const today = "2026-12-01";
const closed = (day: string, at: string, kind: "completed" | "cancelled" = "completed") => ({ at, day, kind });

describe("taskBoard", () => {
  const snap: Snapshot = {
    ...emptySnapshot(),
    tasks: [
      task("later", { dueDate: "2026-12-20" }),
      task("sooner", { dueDate: "2026-12-05" }),
      task("working", { dueDate: "2026-12-08" }),
      task("doneToday2", { closed: closed(today, "2026-12-01T15:00:00.000Z") }),
      task("doneToday1", { closed: closed(today, "2026-12-01T09:00:00.000Z") }),
      task("doneYesterday", { closed: closed("2026-11-30", "2026-11-30T09:00:00.000Z") }),
      task("cancelled", { closed: closed(today, "2026-12-01T10:00:00.000Z", "cancelled") }),
    ],
    sessions: [session("w", "working", 1, { workedMinutes: 10 })],
  };
  const b = taskBoard(snap, today);
  it("puts open tasks in columns by derived state, soonest due first", () => {
    expect(b.notStarted.map((t) => t.id)).toEqual(["sooner", "later"]);
    expect(b.inProgress.map((t) => t.id)).toEqual(["working"]);
  });
  it("shows only what was completed or cancelled today, in that order", () => {
    expect(b.closedToday.map((t) => t.id)).toEqual(["doneToday1", "cancelled", "doneToday2"]);
  });
});

describe("a start date in the task lists", () => {
  it("is mentioned until that day comes, on open tasks only", () => {
    expect(startsText(task("t", { startDate: "2026-12-05" }), today)).toBe("Starts Dec 5");
    expect(startsText(task("t", { startDate: today }), today)).toBeNull();
    expect(startsText(task("t"), today)).toBeNull();
    expect(startsText(task("t", { startDate: "2026-12-05", closed: closed(today, "") }), today)).toBeNull();
  });
  it("doesn't hide the task", () => {
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("t", { startDate: "2026-12-05" })] };
    expect(taskBoard(snap, today).notStarted.map((t) => t.id)).toEqual(["t"]);
  });
});

describe("sessions in the detail panel", () => {
  const closedAt = { at: new Date(2026, 11, 1, 15, 0).toISOString(), day: today }; // 15:00 local, after the 11:00 slot
  const own = [
    session("a", "t", 1, { closed: { ...closedAt, minutes: 47, by: "user" } }),
    session("b", "t", 2, { workedMinutes: 20, plannedMinutes: 45 }),
    session("c", "t", 3),
    session("d", "t", 4, { closed: { ...closedAt, minutes: 0, by: "task" } }),
  ];
  it("counts done out of planned, ignoring dropped sessions", () => {
    expect(sessionCount(own)).toEqual({ done: 1, total: 3 });
  });
  it("describes each session", () => {
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("t")], sessions: own, slots: [slot("b", today, 660, 705)] };
    const items = sessionItems(snap, "t", today);
    expect(items.map((i) => [i.number, i.state])).toEqual([[1, "started"], [2, "done"], [3, "waiting"]]);
    expect(items[0].when).toBe("Today 11:00–11:45 · 20 of 45 min");
    expect(items[2].when).toBe("Not scheduled · 30 min");
  });
});

describe("daysLeft", () => {
  it("labels the number under a task", () => {
    expect(daysLeft("2026-12-10", today)).toEqual({ n: 9, label: "DAYS", late: false });
    expect(daysLeft("2026-12-02", today)).toEqual({ n: 1, label: "DAY", late: false });
    expect(daysLeft(today, today)).toEqual({ n: 0, label: "TODAY", late: false });
    expect(daysLeft("2026-11-28", today)).toEqual({ n: 3, label: "LATE", late: true });
  });
});

describe("the New and Edit forms", () => {
  it("says session lengths in words", () => {
    expect(lengthsText([45, 45, 45, 20])).toBe("3 × 45 min, 20 min");
    expect(lengthsText([90])).toBe("1 h 30 min");
  });
  it("offers open top-level tasks as parents, plus the one a task has now", () => {
    const shut = task("shut", { closed: closed("2026-11-30", "2026-11-30T09:00:00.000Z") });
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("b"), task("a"), shut, task("child", { parentId: "shut" })] };
    expect(parentChoices(snap).map((c) => c.value)).toEqual(["", "a", "b"]);
    expect(parentChoices(snap, snap.tasks[0]).map((c) => c.value)).toEqual(["", "a"]);
    expect(parentChoices(snap, snap.tasks[3]).map((c) => c.value)).toEqual(["", "a", "b", "shut"]);
  });
  it("tells parents with the same title apart by due date", () => {
    const snap: Snapshot = { ...emptySnapshot(), tasks: [task("a", { title: "Essay" }), task("b", { title: "essay", dueDate: "2026-12-20" })] };
    expect(parentChoices(snap).slice(1).every((c) => /due/.test(c.label))).toBe(true);
  });
  it("offers projects that aren't archived, plus the one a task is in now", () => {
    const project = (id: string, status: "active" | "archived") => ({ id, createdAt: "", updatedAt: "", rev: 1, title: id, categoryIds: [], tagIds: [], status });
    const snap: Snapshot = { ...emptySnapshot(), projects: [project("now", "active"), project("old", "archived")] };
    expect(projectChoices(snap).map((c) => c.value)).toEqual(["", "now"]);
    expect(projectChoices(snap, task("t", { projectId: "old" })).map((c) => c.value)).toEqual(["", "now", "old"]);
  });
});
