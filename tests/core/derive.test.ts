import { describe, expect, it } from "vitest";
import { displayNumbers, estimateMinutes, lookups, sessionsFor, sessionsOf, sessionState, slotsBySession, spentMinutes, subtasksAllDone, taskState } from "../../src/core/derive";
import { scheduleSession } from "../../src/core/commands/schedule";
import { DEFAULT_TIMER, emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { at, ok, session, slot, task } from "./helpers";

const today = "2026-12-01";

describe("sessionState", () => {
  it("is waiting without a slot, scheduled with one today or later", () => {
    expect(sessionState(session("s", "t", 1), undefined, DEFAULT_TIMER, today)).toBe("waiting");
    expect(sessionState(session("s", "t", 1), slot("s", today, 600, 630), DEFAULT_TIMER, today)).toBe("scheduled");
  });
  it("is missed when its slot's day has ended and it never started", () => {
    expect(sessionState(session("s", "t", 1), slot("s", "2026-11-30", 600, 630), DEFAULT_TIMER, today)).toBe("missed");
  });
  it("is started once it has worked time or is on the timer", () => {
    expect(sessionState(session("s", "t", 1, { workedMinutes: 5 }), slot("s", "2026-11-30", 600, 630), DEFAULT_TIMER, today)).toBe("started");
    expect(sessionState(session("s", "t", 1), undefined, { ...DEFAULT_TIMER, sessionId: "s" }, today)).toBe("started");
  });
  it("is done or dropped once closed", () => {
    const closed = { at: "2026-12-01T10:00:00.000Z", day: today };
    expect(sessionState(session("s", "t", 1, { closed: { ...closed, minutes: 30, by: "user" } }), undefined, DEFAULT_TIMER, today)).toBe("done");
    expect(sessionState(session("s", "t", 1, { closed: { ...closed, minutes: 0, by: "task" } }), undefined, DEFAULT_TIMER, today)).toBe("dropped");
  });
});

describe("task totals and state", () => {
  const closed = { at: "2026-12-01T10:00:00.000Z", day: today };
  const own = [
    session("a", "t", 1, { plannedMinutes: 45, workedMinutes: 47, closed: { ...closed, minutes: 47, by: "user" } }),
    session("b", "t", 2, { plannedMinutes: 45, workedMinutes: 20 }),
    session("c", "t", 3, { plannedMinutes: 45, closed: { ...closed, minutes: 0, by: "task" } }),
  ];
  it("adds up the estimate: real minutes of finished sessions, planned minutes of open ones, nothing for dropped ones", () => {
    expect(estimateMinutes(own)).toBe(92);
  });
  it("adds up real minutes spent", () => {
    expect(spentMinutes(own)).toBe(67);
  });
  it("is in progress as soon as any time was worked, not started otherwise", () => {
    expect(taskState(task("t"), own)).toBe("in-progress");
    expect(taskState(task("t"), [session("x", "t", 1)])).toBe("not-started");
    expect(taskState(task("t", { closed: { ...closed, kind: "completed" } }), own)).toBe("completed");
  });
  it("knows when every subtask is done", () => {
    const parent = task("p");
    const done = { ...closed, kind: "completed" as const };
    expect(subtasksAllDone(parent, [parent, task("a", { parentId: "p", closed: done }), task("b", { parentId: "p" })])).toBe(false);
    expect(subtasksAllDone(parent, [parent, task("a", { parentId: "p", closed: done }), task("b", { parentId: "p", closed: { ...closed, kind: "cancelled" } })])).toBe(true);
    expect(subtasksAllDone(parent, [parent])).toBe(false);
  });
});

describe("lookups", () => {
  const snap: Snapshot = {
    ...emptySnapshot(),
    tasks: [task("t"), task("u")],
    sessions: [session("a", "t", 1), session("x", "u", 1), session("b", "t", 2), session("gone", "t", 3, { closed: { at: "", day: "2026-12-01", minutes: 0, by: "task" } })],
    slots: [slot("b", "2026-12-01", 600, 630)],
  };
  it("give the same answers as working them out from the lists", () => {
    const l = lookups(snap);
    expect(l.slots).toEqual(slotsBySession(snap.slots));
    expect(l.numbers).toEqual(displayNumbers(snap.sessions, slotsBySession(snap.slots)));
    for (const owner of ["t", "u", "nobody"]) expect(sessionsFor(snap, owner)).toEqual(sessionsOf(owner, snap.sessions));
  });
  it("are built once per snapshot, and again after a change", () => {
    expect(lookups(snap)).toBe(lookups(snap));
    expect([...lookups(snap).numbers]).toEqual(expect.arrayContaining([["b", 1], ["a", 2]]));
    const next = ok(snap, scheduleSession, { sessionId: "a", date: "2026-12-01", startMinute: 540 }, at("08:00"));
    expect(lookups(next)).not.toBe(lookups(snap));
    expect([...lookups(next).numbers]).toEqual(expect.arrayContaining([["a", 1], ["b", 2]]));
  });
});

describe("displayNumbers", () => {
  it("numbers placed and finished sessions by time, then waiting ones by creation", () => {
    const sessions = [session("w1", "t", 1), session("late", "t", 2), session("early", "t", 3), session("w2", "t", 4)];
    const slots = slotsBySession([slot("late", "2026-12-02", 600, 630), slot("early", "2026-12-01", 900, 930)]);
    const n = displayNumbers(sessions, slots);
    expect([n.get("early"), n.get("late"), n.get("w1"), n.get("w2")]).toEqual([1, 2, 3, 4]);
  });
  it("skips dropped sessions", () => {
    const dropped = session("d", "t", 1, { closed: { at: "2026-12-01T10:00:00.000Z", day: today, minutes: 0, by: "task" } });
    const n = displayNumbers([dropped, session("w", "t", 2)], new Map());
    expect(n.has("d")).toBe(false);
    expect(n.get("w")).toBe(1);
  });
});
