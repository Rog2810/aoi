import { describe, expect, it } from "vitest";
import { execute, type Command } from "../../src/core/command";
import { clearAllData } from "../../src/core/commands/data";
import { discardDraft, draftPlan, inDraft, keepDraft, startDraft } from "../../src/core/commands/draft";
import { deleteEvent, saveEvent } from "../../src/core/commands/events";
import { archiveProject } from "../../src/core/commands/projects";
import { resizeSession, scheduleProjectSession, scheduleSession, unscheduleSession } from "../../src/core/commands/schedule";
import { addTaskSessions, cancelTask, completeTask, deleteSession, deleteTask, reopenTask, restoreSession, updateTask } from "../../src/core/commands/tasks";
import { finishSession, pauseTimer, skipSession, startTimer, tidyUp } from "../../src/core/commands/timer";
import { estimateMinutes, lookups, sessionsOf } from "../../src/core/derive";
import type { Project } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { todaysQueue } from "../../src/core/timer";
import { at, ids, session, slot, task } from "./helpers";

const TUE = "2026-12-01";
const WED = "2026-12-02";
const THU = "2026-12-03";
const stamp = { createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1 };
const project: Project = { id: "p", ...stamp, title: "Portfolio", categoryIds: [], tagIds: [], status: "active" };

// Ids stay unique across a whole test: a draft holds sessions that aren't in the tables yet.
const newId = ids();
const run = <A,>(s: Snapshot, c: Command<A>, a: A, now = at("08:00")) => execute(s, c, a, now, () => `new-${newId()}`);
const go = <A,>(s: Snapshot, c: Command<A>, a: A, now?: Date): Snapshot => {
  const r = run(s, c, a, now);
  if (!r.result.ok) throw new Error(r.result.error);
  return r.snap;
};
const no = <A,>(s: Snapshot, c: Command<A>, a: A, now?: Date): string => {
  const { result } = run(s, c, a, now);
  if (result.ok) throw new Error("expected a failure");
  return result.error;
};
/** The usual command, on the draft. */
const dr = <A,>(s: Snapshot, c: Command<A>, a: A, now?: Date) => go(s, inDraft(c), a, now);
const plan = (s: Snapshot, now = at("08:00")) => draftPlan({ snap: s, now, newId: () => "x" });
const keep = (s: Snapshot, now = at("08:00")) => go(s, keepDraft, { told: plan(s, now).misfits.map((m) => m.session.id) }, now);
const place = (s: Snapshot, id: string) => {
  const x = s.slots.find((y) => y.sessionId === id);
  return x && [x.date, x.startMinute, x.endMinute];
};
const find = (s: Snapshot, id: string) => s.sessions.find((x) => x.id === id);

// Biology: a today 10:00, b tomorrow 10:00, c waiting. Project session q tomorrow 14:00.
const S = { defaultMinutes: 60, plannedMinutes: 60 };
const real: Snapshot = {
  ...emptySnapshot(),
  tasks: [task("t", { title: "Biology" }), task("u", { title: "Essay" })],
  projects: [project],
  sessions: [session("a", "t", 1, S), session("b", "t", 2, S), session("c", "t", 3, { plannedMinutes: 90, defaultMinutes: 90 }), session("e", "u", 1, S), session("q", "p", 1, { ...S, ownerType: "project" })],
  slots: [slot("a", TUE, 600, 660), slot("b", WED, 600, 660), slot("q", WED, 840, 900)],
};
const drafting = go(real, startDraft, undefined);
const event = (date: string, startMinute: number, endMinute: number) => ({ title: "Dentist", date, startMinute, endMinute, recurrence: "never" as const, overlapPolicy: "exclusive" as const, categoryIds: [], tagIds: [] });

describe("starting, keeping and discarding", () => {
  it("starts as a copy of the real plan, one at a time", () => {
    const p = plan(drafting);
    expect(p.snap.slots).toEqual(real.slots);
    expect(p.snap.sessions).toEqual(real.sessions);
    expect(p.changed.size).toBe(0);
    expect(no(drafting, startDraft, undefined)).toMatch(/already open/);
  });
  it("changes only the draft until it is kept", () => {
    let s = dr(drafting, scheduleSession, { sessionId: "a", date: THU, startMinute: 600 });
    s = dr(s, scheduleSession, { sessionId: "c", date: TUE, startMinute: 600 }); // into the place a left
    s = dr(s, unscheduleSession, { sessionId: "b" });
    expect(s.slots).toEqual(real.slots);
    expect(s.sessions).toEqual(real.sessions);
    expect(todaysQueue(s, TUE).map((q) => q.session.id)).toEqual(["a"]);
    expect([...plan(s).changed].sort()).toEqual(["a", "b", "c"]);
    const k = keep(s);
    expect(k.draft).toBeNull();
    expect([place(k, "a"), place(k, "b"), place(k, "c"), place(k, "q")]).toEqual([[THU, 600, 660], undefined, [TUE, 600, 690], [WED, 840, 900]]);
  });
  it("saves exactly what the draft showed, and touches nothing else", () => {
    const s = dr(drafting, scheduleSession, { sessionId: "a", date: THU, startMinute: 600 });
    const r = run(s, keepDraft, { told: [] });
    expect(r.result).toMatchObject({ ok: true, changes: { put: { slots: [{ id: "a-slot", date: THU, rev: 2 }] }, del: { meta: ["draft"] } } });
    expect(Object.keys((r.result as { changes: { put: object } }).changes.put)).toEqual(["slots"]);
  });
  it("discarding leaves the real plan exactly as it was", () => {
    let s = dr(drafting, scheduleSession, { sessionId: "a", date: THU, startMinute: 600 });
    s = dr(s, resizeSession, { sessionId: "b", startMinute: 600, endMinute: 720 });
    s = dr(s, deleteSession, { sessionId: "c" });
    expect(go(s, discardDraft, undefined)).toEqual(real);
  });
  it("moving something back where it was is no change", () => {
    let s = dr(drafting, scheduleSession, { sessionId: "b", date: THU, startMinute: 600 });
    s = dr(s, scheduleSession, { sessionId: "b", date: WED, startMinute: 600 });
    expect(plan(s).changed.size).toBe(0);
    expect(keep(s)).toEqual(real);
    expect(s.draft!.sessions).toEqual([]); // so it follows the real plan again: no "doesn't fit" once its day is over
    expect(plan(s, at("12:00", THU)).misfits).toEqual([]);
  });
  it("uses the usual placement rules, against the drafted plan", () => {
    expect(no(drafting, inDraft(scheduleSession), { sessionId: "c", date: WED, startMinute: 600 })).toMatch(/overlaps Biology, session 2/);
    const s = dr(drafting, unscheduleSession, { sessionId: "b" });
    expect(place(plan(dr(s, scheduleSession, { sessionId: "c", date: WED, startMinute: 600 })).snap, "c")).toEqual([WED, 600, 690]);
  });
  it("does nothing once another tab kept or discarded the draft", () => {
    for (const s of [go(drafting, discardDraft, undefined), keep(drafting)]) {
      expect(no(s, inDraft(scheduleSession), { sessionId: "a", date: THU, startMinute: 600 })).toMatch(/already kept or discarded/);
      expect(no(s, keepDraft, { told: [] })).toMatch(/already kept or discarded/);
      expect(no(s, discardDraft, undefined)).toMatch(/already kept or discarded/);
    }
  });
  it("goes when all data is cleared", () => {
    expect(go(drafting, clearAllData, undefined).draft).toBeNull();
  });
});

describe("lengths, splits, new and deleted sessions", () => {
  it("keeps a resize with the session's length", () => {
    const k = keep(dr(drafting, resizeSession, { sessionId: "b", startMinute: 600, endMinute: 690 }));
    expect(place(k, "b")).toEqual([WED, 600, 690]);
    expect(find(k, "b")).toMatchObject({ plannedMinutes: 90, defaultMinutes: 60 });
  });
  it("splits only in the draft, and keeps both parts", () => {
    let s = dr(drafting, scheduleSession, { sessionId: "c", date: THU, startMinute: 600, minutes: 60 });
    expect(sessionsOf("t", s.sessions)).toHaveLength(3);
    const part = plan(s).snap.sessions.find((x) => x.ownerId === "t" && !find(real, x.id))!;
    s = dr(s, scheduleSession, { sessionId: part.id, date: THU, startMinute: 900 });
    const k = keep(s);
    expect([place(k, "c"), place(k, part.id)]).toEqual([[THU, 600, 660], [THU, 900, 930]]);
    expect(estimateMinutes(sessionsOf("t", k.sessions))).toBe(estimateMinutes(sessionsOf("t", real.sessions)));
  });
  it("adds and deletes sessions only in the draft, and a delete can be undone there", () => {
    let s = dr(drafting, addTaskSessions, { taskId: "u", minutes: 30, count: 2 });
    s = dr(s, deleteSession, { sessionId: "b" });
    expect(s.sessions).toEqual(real.sessions);
    const undone = dr(s, restoreSession, { session: find(real, "b")!, slot: real.slots[1] });
    expect(place(plan(undone).snap, "b")).toEqual([WED, 600, 660]);
    const k = keep(s);
    expect(find(k, "b")).toBeUndefined();
    expect(place(k, "b")).toBeUndefined();
    expect(sessionsOf("u", k.sessions).map((x) => x.seq)).toEqual([1, 2, 3]);
  });
  it("numbers new sessions after ones the task was given in the meantime", () => {
    let s = dr(drafting, addTaskSessions, { taskId: "u", minutes: 30 });
    s = go(s, addTaskSessions, { taskId: "u", minutes: 45 });
    expect(sessionsOf("u", keep(s).sessions).map((x) => [x.seq, x.plannedMinutes])).toEqual([[1, 60], [2, 45], [3, 30]]);
  });
  it("project sessions are made and removed only in the draft", () => {
    let s = dr(drafting, scheduleProjectSession, { projectId: "p", date: THU, startMinute: 600 });
    s = dr(s, unscheduleSession, { sessionId: "q" });
    expect(s.sessions).toEqual(real.sessions);
    const own = sessionsOf("p", keep(s).sessions);
    expect(own).toHaveLength(1);
    expect(own[0].id).not.toBe("q");
  });
});

describe("what really happens while drafting", () => {
  const moved = dr(drafting, scheduleSession, { sessionId: "a", date: THU, startMinute: 600 });

  it("a finished session stays finished, where it was", () => {
    let s = go(moved, startTimer, { sessionId: "a" }, at("10:00"));
    expect(plan(s, at("10:05")).snap.slots.find((x) => x.sessionId === "a")).toMatchObject({ date: TUE }); // already while it runs
    s = go(s, finishSession, { sessionId: "a", minutes: 60 }, at("11:00"));
    const p = plan(s, at("11:00"));
    expect([p.changed.size, p.misfits.length, p.outdated]).toEqual([0, 0, 1]);
    const k = keep(s, at("11:00"));
    expect(find(k, "a")!.closed).toMatchObject({ minutes: 60 });
    expect(place(k, "a")).toEqual([TUE, 600, 660]);
  });
  it("a session skipped without work goes back to its drafted place", () => {
    let s = go(moved, startTimer, { sessionId: "a" }, at("10:00"));
    s = go(s, skipSession, { sessionId: "a" }, at("10:00"));
    expect(place(plan(s, at("10:01")).snap, "a")).toEqual([THU, 600, 660]);
  });
  it("moving the session on the timer is refused", () => {
    const s = go(drafting, startTimer, { sessionId: "c" }, at("10:00"));
    expect(no(s, inDraft(scheduleSession), { sessionId: "c", date: THU, startMinute: 600 }, at("10:01"))).toMatch(/on the timer/);
  });
  it("a session placed where a started one really is doesn't fit any more", () => {
    let s = dr(moved, scheduleSession, { sessionId: "c", date: TUE, startMinute: 600 });
    s = go(s, startTimer, { sessionId: "a" }, at("10:00"));
    s = go(s, pauseTimer, undefined, at("10:20"));
    const p = plan(s, at("10:20"));
    expect(p.misfits).toMatchObject([{ session: { id: "c" }, waits: true, problem: expect.stringMatching(/overlaps Biology, session 1/) }]);
    expect(place(p.snap, "c")).toBeUndefined();
  });
  it("a deleted session, or one whose task was completed, cancelled or deleted, drops out", () => {
    for (const s of [go(moved, deleteSession, { sessionId: "a" }), go(moved, completeTask, { taskId: "t" }), go(moved, cancelTask, { taskId: "t" }), go(moved, deleteTask, { taskId: "t" })]) {
      const p = plan(s);
      expect([p.changed.size, p.misfits.length, p.outdated]).toEqual([0, 0, 1]);
      const { draft: _, ...before } = s;
      const { draft: __, ...after } = keep(s);
      expect(after).toEqual(before);
    }
  });
  it("undoing that brings its drafted place back", () => {
    const s = go(go(moved, completeTask, { taskId: "t" }), reopenTask, { taskId: "t" });
    expect(place(plan(s).snap, "a")).toEqual([THU, 600, 660]);
  });
  it("sessions the draft doesn't change follow the real plan", () => {
    let s = go(moved, updateTask, { taskId: "u", title: "Essay", dueDate: "2026-12-10", categoryIds: [], tagIds: [], estimateMinutes: 90 });
    s = go(s, finishSession, { sessionId: "b", minutes: 30 }, at("10:00"));
    const k = keep(s, at("10:00"));
    expect(estimateMinutes(sessionsOf("u", k.sessions))).toBe(90);
    expect(find(k, "b")!.closed).toBeDefined();
  });
  it("follows a new estimate if there's room, else keeps the drafted length", () => {
    const edit = { taskId: "u", title: "Essay", dueDate: "2026-12-10", categoryIds: [], tagIds: [], estimateMinutes: 45, preferredSessionMinutes: 45 };
    const s = dr(drafting, scheduleSession, { sessionId: "e", date: THU, startMinute: 540 });
    expect(place(plan(go(s, updateTask, edit)).snap, "e")).toEqual([THU, 540, 585]);
    const longer = { ...edit, estimateMinutes: 90, preferredSessionMinutes: 90 };
    expect(place(plan(go(s, updateTask, longer)).snap, "e")).toEqual([THU, 540, 630]);
    const tight = dr(s, scheduleSession, { sessionId: "a", date: THU, startMinute: 600 });
    const p = plan(go(tight, updateTask, longer));
    expect([place(p.snap, "e"), place(p.snap, "a")]).toEqual([[THU, 540, 600], [THU, 600, 660]]);
    expect(find(p.snap, "e")!.plannedMinutes).toBe(60);
  });
});

describe("a split session that was worked on meanwhile", () => {
  let split = dr(drafting, scheduleSession, { sessionId: "c", date: THU, startMinute: 600, minutes: 60 });
  const part = plan(split).snap.sessions.find((x) => x.ownerId === "t" && !find(real, x.id))!.id;
  split = dr(split, scheduleSession, { sessionId: part, date: THU, startMinute: 900 });

  it("is whole again, and its part isn't counted twice", () => {
    let s = go(split, startTimer, { sessionId: "c" }, at("09:00"));
    s = go(s, pauseTimer, undefined, at("09:20"));
    const now = at("09:21");
    expect(plan(s, now).misfits).toMatchObject([{ session: { id: part }, waits: false, problem: expect.stringMatching(/split off/) }]);
    expect(no(s, keepDraft, { told: [] }, now)).toMatch(/no longer fits/);
    const k = keep(s, now);
    expect(find(k, part)).toBeUndefined();
    expect(estimateMinutes(sessionsOf("t", k.sessions))).toBe(estimateMinutes(sessionsOf("t", real.sessions)));
  });
  it("placing it again in the draft doesn't bring the part back", () => {
    let s = go(split, startTimer, { sessionId: "c" }, at("09:00"));
    s = go(s, startTimer, { sessionId: "a" }, at("09:20")); // c has 20 minutes now and is off the timer
    s = dr(s, scheduleSession, { sessionId: "c", date: THU, startMinute: 600 }, at("09:21"));
    const p = plan(s, at("09:21"));
    expect(place(p.snap, "c")).toEqual([THU, 600, 690]);
    expect(find(p.snap, part)).toBeUndefined();
  });
});

describe("places that can't be used any more", () => {
  it("a new event over a drafted session sends it back to waiting at its own length, and Keep says so first", () => {
    let s = dr(drafting, scheduleSession, { sessionId: "a", date: THU, startMinute: 600 });
    s = dr(s, resizeSession, { sessionId: "a", startMinute: 600, endMinute: 690 });
    s = go(s, saveEvent, event(THU, 630, 700));
    const p = plan(s);
    expect(p.misfits).toMatchObject([{ session: { id: "a" }, slot: { date: THU, startMinute: 600 }, waits: true, problem: expect.stringMatching(/Dentist/) }]);
    expect(place(p.snap, "a")).toBeUndefined();
    expect(no(s, keepDraft, { told: [] })).toMatch(/no longer fits/);
    const k = keep(s);
    expect(place(k, "a")).toBeUndefined();
    expect(find(k, "a")).toMatchObject({ plannedMinutes: 60 });
    // Without the event it fits again, as it was drafted.
    expect(place(plan(go(s, deleteEvent, { id: s.events[0].id })).snap, "a")).toEqual([THU, 600, 690]);
  });
  it("a project session that doesn't fit is left out, and named", () => {
    let s = dr(drafting, scheduleSession, { sessionId: "q", date: THU, startMinute: 840 });
    s = go(s, saveEvent, event(THU, 840, 900));
    expect(plan(s).misfits).toMatchObject([{ session: { id: "q" }, waits: false }]);
    expect(find(keep(s), "q")).toBeUndefined();
  });
  it("days that ended send their sessions back; later ones are kept", () => {
    let s = dr(drafting, scheduleSession, { sessionId: "c", date: TUE, startMinute: 900 });
    s = dr(s, scheduleSession, { sessionId: "e", date: THU, startMinute: 900 });
    const p = plan(s, at("12:00", WED));
    expect(p.misfits).toMatchObject([{ session: { id: "c" }, problem: expect.stringMatching(/ended/) }]);
    expect(place(keep(s, at("12:00", WED)), "e")).toEqual([THU, 900, 960]);
  });
  it("today, a session that could still be under way is kept, but not one whose time is over", () => {
    const s = dr(drafting, scheduleSession, { sessionId: "c", date: TUE, startMinute: 900 }); // 15:00 to 16:30
    expect(plan(s, at("16:00")).misfits).toHaveLength(0);
    expect(plan(s, at("16:30")).misfits).toMatchObject([{ problem: expect.stringMatching(/passed/) }]);
  });
  it("a missed session keeps its later drafted place and length, even a project's, which the end of the day deleted", () => {
    let s = dr(drafting, scheduleSession, { sessionId: "a", date: "2026-12-05", startMinute: 600 });
    s = dr(s, resizeSession, { sessionId: "a", startMinute: 600, endMinute: 690 });
    s = dr(s, scheduleSession, { sessionId: "q", date: "2026-12-05", startMinute: 840 });
    const later = at("09:00", THU);
    s = go(s, tidyUp, undefined, later);
    expect(find(s, "q")).toBeUndefined();
    expect(s.missed.map((m) => m.sessionId).sort()).toEqual(["a", "b", "q"]);
    const k = keep(s, later);
    expect([place(k, "a"), place(k, "q")]).toEqual([["2026-12-05", 600, 690], ["2026-12-05", 840, 900]]);
    expect(place(k, "b")).toBeUndefined(); // missed for real, and the draft had left it alone
    expect(k.missed).toHaveLength(3);
  });
  it("an archived project's drafted sessions go with it", () => {
    let s = dr(drafting, scheduleProjectSession, { projectId: "p", date: THU, startMinute: 600 });
    s = go(s, archiveProject, { id: "p" });
    expect(plan(s).misfits).toHaveLength(0);
    expect(sessionsOf("p", keep(s).sessions)).toHaveLength(0);
  });
  it("numbers the session in the way as the draft shows it", () => {
    let s = dr(drafting, scheduleSession, { sessionId: "b", date: TUE, startMinute: 720 });
    s = dr(s, scheduleSession, { sessionId: "e", date: TUE, startMinute: 660 });
    s = go(s, startTimer, { sessionId: "a" }, at("10:00"));
    s = go(s, finishSession, { sessionId: "a", minutes: 75 }, at("11:15"));
    const p = plan(s, at("11:15"));
    expect(p.misfits).toMatchObject([{ session: { id: "e" }, problem: "That time overlaps Biology, session 1." }]);
    expect(lookups(p.snap).numbers.get("b")).toBe(2);
  });
});
