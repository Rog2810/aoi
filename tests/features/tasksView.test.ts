import { describe, expect, it } from "vitest";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { sessionCount, sessionItems, taskBoard } from "../../src/features/tasks/view";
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
  it("shows only today's completions, in completion order", () => {
    expect(b.completedToday.map((t) => t.id)).toEqual(["doneToday1", "doneToday2"]);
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
