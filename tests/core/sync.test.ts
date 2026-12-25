import { describe, expect, it } from "vitest";
import { ChangeBuilder, TABLES } from "../../src/core/changeset";
import { done, type Command } from "../../src/core/command";
import { updateSettings } from "../../src/core/commands/settings";
import { scheduleSession, unscheduleSession } from "../../src/core/commands/schedule";
import { completeTask, deleteTask } from "../../src/core/commands/tasks";
import { finishSession, pauseTimer, startTimer, tidyUp } from "../../src/core/commands/timer";
import { recordProblem } from "../../src/core/commands/backup";
import { loadDemoData } from "../../src/core/commands/data";
import { applyToSnapshot, emptySnapshot, toRecords, type Snapshot } from "../../src/core/snapshot";
import { canonical, changesSince, mergeIncoming, same, shared, splitKey } from "../../src/core/sync";
import { at, ok, session, slot, task } from "./helpers";

/** What the other device's changes since `base` do to this one. */
function receive(base: Snapshot, mine: Snapshot, theirs: Snapshot, now = at()): Snapshot {
  const b = shared(toRecords(base));
  return applyToSnapshot(mine, mergeIncoming(toRecords(mine), b, changesSince(b, shared(toRecords(theirs))), now).changes);
}
const put = <K extends (typeof TABLES)[number]>(s: Snapshot, table: K, ...records: Parameters<typeof ChangeBuilder.prototype.put<K>>[1][]) => {
  const cmd: Command<void> = () => { const b = new ChangeBuilder(); for (const r of records) b.put(table, r); return done(b); };
  return ok(s, cmd, undefined);
};
const later = { updatedAt: "2026-12-01T10:00:00.000Z", rev: 2 };
const latest = { updatedAt: "2026-12-01T11:00:00.000Z", rev: 2 };

const start = () => {
  const s = put(emptySnapshot(), "tasks", task("t"));
  return put(s, "sessions", session("a", "t", 1, { plannedMinutes: 60 }), session("b", "t", 2, { plannedMinutes: 60 }));
};

describe("merging two devices", () => {
  it("combines different fields of the same task", () => {
    const base = start();
    const got = receive(base, put(base, "tasks", task("t", { title: "New", ...later })), put(base, "tasks", task("t", { notes: "Hi", ...latest })));
    expect(got.tasks[0]).toMatchObject({ title: "New", notes: "Hi" });
  });

  it("uses the latest edit where both changed the same field, whichever device merges", () => {
    const base = start();
    const [x, y] = [put(base, "tasks", task("t", { title: "Old", ...later })), put(base, "tasks", task("t", { title: "Newest", ...latest }))];
    expect(receive(base, x, y).tasks[0].title).toBe("Newest");
    expect(receive(base, y, x).tasks[0].title).toBe("Newest");
  });

  it("deletes what the other device deleted, but keeps a task that was edited here, with its sessions", () => {
    const base = start();
    const gone = ok(base, deleteTask, { taskId: "t" });
    expect(receive(base, base, gone).tasks).toEqual([]);
    const edited = put(base, "tasks", task("t", { title: "Edited", ...later }));
    for (const got of [receive(base, edited, gone), receive(base, gone, edited)]) {
      expect(got.tasks.map((t) => t.title)).toEqual(["Edited"]);
      expect(got.sessions.map((s) => s.id).sort()).toEqual(["a", "b"]);
    }
  });

  it("brings a deleted task back when time was worked on it on the other device", () => {
    const base = start();
    const worked = ok(ok(base, startTimer, { sessionId: "a" }, at("12:00")), pauseTimer, undefined, at("12:20"));
    const gone = ok(base, deleteTask, { taskId: "t" });
    for (const got of [receive(base, gone, worked), receive(base, worked, gone)]) {
      expect(got.tasks).toHaveLength(1);
      expect(got.sessions.find((s) => s.id === "a")!.workedMinutes).toBe(20);
    }
  });

  it("a session scheduled on both devices gets one place, the latest", () => {
    const base = start();
    const plan = (hour: number, id: string, made: string) => ok(base, scheduleSession, { sessionId: "a", date: "2026-12-02", startMinute: hour * 60 }, at(made), () => id);
    const [x, y] = [plan(9, "s1", "12:00"), plan(14, "s2", "12:05")];
    for (const got of [receive(base, x, y), receive(base, y, x)]) expect(got.slots.map((p) => p.startMinute)).toEqual([14 * 60]);
  });

  it("a session moved on one device and unscheduled on the other stays where it was moved", () => {
    const base = put(start(), "slots", slot("a", "2026-12-02", 600, 660));
    const got = receive(base, ok(base, unscheduleSession, { sessionId: "a" }), ok(base, scheduleSession, { sessionId: "a", date: "2026-12-03", startMinute: 600 }));
    expect(got.slots.map((p) => p.date)).toEqual(["2026-12-03"]);
  });

  it("completing a task here and planning its session there leaves nothing on the timebox", () => {
    const base = start();
    const got = receive(base, ok(base, completeTask, { taskId: "t" }), ok(base, scheduleSession, { sessionId: "a", date: "2026-12-02", startMinute: 600 }));
    expect(got.slots).toEqual([]);
    expect(got.sessions.every((s) => s.closed)).toBe(true);
  });

  it("keeps the longer work when a session was finished there and closed with its task here", () => {
    const base = start();
    const got = receive(base, ok(base, completeTask, { taskId: "t" }), ok(base, finishSession, { sessionId: "a", minutes: 40 }));
    expect(got.sessions.find((s) => s.id === "a")).toMatchObject({ workedMinutes: 40, closed: { minutes: 40, by: "user" } });
  });

  it("two timers: the later one stays, and the time on the other is saved", () => {
    const base = start();
    const [x, y] = [ok(base, startTimer, { sessionId: "a" }, at("12:00")), ok(base, startTimer, { sessionId: "b" }, at("12:20"))];
    for (const got of [receive(base, x, y, at("12:30")), receive(base, y, x, at("12:30"))]) {
      expect(got.timer.sessionId).toBe("b");
      expect(got.sessions.find((s) => s.id === "a")!.workedMinutes).toBe(30);
    }
  });

  it("two devices that both end a forgotten pause make one session for the rest", () => {
    const base = ok(ok(start(), startTimer, { sessionId: "a" }, at("12:00")), pauseTimer, undefined, at("12:20"));
    const [x, y] = [ok(base, tidyUp, undefined, at("13:21"), () => "x"), ok(base, tidyUp, undefined, at("13:22"), () => "y")];
    const got = receive(base, x, y);
    expect(got.sessions).toHaveLength(3);
    expect(got.sessions.reduce((n, s) => n + s.plannedMinutes, 0)).toBe(120);
  });

  it("joins the same label made on both devices, and what used it", () => {
    const label = (id: string) => ({ id, ...later, createdAt: id === "c1" ? "2026-11-01T00:00:00.000Z" : "2026-11-02T00:00:00.000Z", name: "School", color: "slate" as const, order: 1 });
    const x = put(put(emptySnapshot(), "categories", label("c1")), "tasks", task("t1", { categoryIds: ["c1"] }));
    const y = put(put(emptySnapshot(), "categories", label("c2")), "tasks", task("t2", { categoryIds: ["c2"] }));
    for (const got of [receive(emptySnapshot(), x, y), receive(emptySnapshot(), y, x)]) {
      expect(got.categories.map((c) => c.id)).toEqual(["c1"]);
      expect(got.tasks.map((t) => t.categoryIds)).toEqual([["c1"], ["c1"]]);
    }
  });

  it("keeps a graded assignment when its class was deleted on the other device", () => {
    const parts = [{ id: "p", name: "Labs", weight: 100, dropLowest: 0 }];
    const stamps = { createdAt: later.updatedAt, ...later };
    const work = { id: "w", ...stamps, classId: "k", partId: "p", title: "Lab 1", order: 1 };
    const base = put(put(emptySnapshot(), "classes", { id: "k", ...stamps, name: "Bio", color: "sage", parts, order: 1 }), "assignments", work);
    const graded = put(base, "assignments", { ...work, ...latest, grade: { score: 9, outOf: 10, day: "2026-12-01" } });
    const got = receive(base, { ...base, classes: [], assignments: [] }, graded);
    expect([got.classes.length, got.assignments.length]).toEqual([1, 1]);
  });

  it("keeps a weight set on one device and a grade entered on the other", () => {
    const stamps = { createdAt: later.updatedAt, ...later };
    const work = { id: "w", ...stamps, classId: "k", partId: "p", title: "Lab 1", order: 1 };
    const parts = [{ id: "p", name: "Labs", weight: 100, dropLowest: 0 }];
    const base = put(put(emptySnapshot(), "classes", { id: "k", ...stamps, name: "Bio", color: "sage", parts, order: 1 }), "assignments", work);
    const grade = { score: 9, outOf: 10, day: "2026-12-01" };
    const weighed = put(base, "assignments", { ...work, ...latest, weight: 9.8 });
    expect(receive(base, weighed, put(base, "assignments", { ...work, ...latest, grade })).assignments[0]).toMatchObject({ weight: 9.8, grade });
  });

  it("shares day end and week start, but each device keeps its own look", () => {
    const base = emptySnapshot();
    const mine = ok(base, updateSettings, { theme: "quiet", mode: "dark" });
    const got = receive(base, mine, ok(base, updateSettings, { dayEndMinute: 120, theme: "glass" }));
    expect(got.settings).toMatchObject({ dayEndMinute: 120, theme: "quiet", mode: "dark" });
  });

  it("everything that is sent is accepted on the other side, and an empty device ends up the same", () => {
    const demo = ok(emptySnapshot(), loadDemoData, undefined);
    const out = changesSince(new Map(), shared(toRecords(demo)));
    for (const c of out) expect(recordProblem(splitKey(c.key).table, c.record!)).toBeNull();
    const got = receive(emptySnapshot(), emptySnapshot(), demo);
    expect(same(sorted(got), sorted(demo))).toBe(true);
    expect(recordProblem("tasks", { id: "x" })).not.toBeNull();
  });

  it("finds nothing to change the second time", () => {
    const base = start();
    const [x, y] = [ok(base, completeTask, { taskId: "t" }), ok(base, finishSession, { sessionId: "a", minutes: 40 })];
    const merged = receive(base, x, y);
    expect(same(sorted(receive(y, y, merged)), sorted(merged))).toBe(true); // the other device just takes the result
  });
});

const sorted = (s: Snapshot): string[] => [...shared(toRecords(s))].map(([k, r]) => k + canonical(r)).sort();
