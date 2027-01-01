import { describe, expect, it } from "vitest";
import type { Command } from "../../src/core/command";
import { deleteEvent, saveEvent, type EventInput } from "../../src/core/commands/events";
import { freeMinutesFrom, resizeSession, scheduleProjectSession, scheduleSession, unscheduleSession } from "../../src/core/commands/schedule";
import { startTimer } from "../../src/core/commands/timer";
import { estimateMinutes, sessionsOf } from "../../src/core/derive";
import type { CalendarEvent, Project } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { at, err, ids, ok, session, task } from "./helpers";

const today = "2026-12-01";
const early = at("08:00"); // most tests plan later in the day, so "now" is early morning
const go = <A,>(s: Snapshot, c: Command<A>, a: A, now = early) => ok(s, c, a, now);
const no = <A,>(s: Snapshot, c: Command<A>, a: A, now = early) => err(s, c, a, now);
const ctx = (snap: Snapshot, now = early) => ({ snap, now, newId: ids(snap) });

const stamp = { createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1 };
const event = (id: string, start: number, end: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, ...stamp, title: id, date: today, startMinute: start, endMinute: end, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});
const project = (id: string, extra: Partial<Project> = {}): Project => ({ id, ...stamp, title: id, categoryIds: [], tagIds: [], status: "active", ...extra });

const base: Snapshot = {
  ...emptySnapshot(),
  tasks: [task("t", { title: "Lab report" })],
  sessions: [session("a", "t", 1, { plannedMinutes: 45, defaultMinutes: 45 }), session("b", "t", 2, { plannedMinutes: 60, defaultMinutes: 60 })],
  events: [event("Lecture", 540, 630), event("Study group", 780, 840, { overlapPolicy: "allows-parallel-work" })],
};

describe("scheduleSession", () => {
  it("places a session for its planned length", () => {
    expect(go(base, scheduleSession, { sessionId: "a", date: today, startMinute: 660 }).slots).toMatchObject([{ sessionId: "a", startMinute: 660, endMinute: 705 }]);
  });
  it("moves an existing slot instead of adding a second one, and may overlap its own old place", () => {
    let s = go(base, scheduleSession, { sessionId: "a", date: today, startMinute: 660 });
    const id = s.slots[0].id;
    s = go(s, scheduleSession, { sessionId: "a", date: today, startMinute: 670 });
    s = go(s, scheduleSession, { sessionId: "a", date: "2026-12-02", startMinute: 600 });
    expect(s.slots).toMatchObject([{ id, date: "2026-12-02", startMinute: 600 }]);
  });
  it("blocks exclusive events but allows parallel-work ones", () => {
    expect(no(base, scheduleSession, { sessionId: "a", date: today, startMinute: 600 }).error).toMatch(/Lecture/);
    expect(go(base, scheduleSession, { sessionId: "a", date: today, startMinute: 780 }).slots).toHaveLength(1);
  });
  it("blocks other sessions and names them; touching is fine", () => {
    const s = go(base, scheduleSession, { sessionId: "a", date: today, startMinute: 660 });
    expect(no(s, scheduleSession, { sessionId: "b", date: today, startMinute: 690 }).error).toMatch(/Lab report, session 1/);
    expect(go(s, scheduleSession, { sessionId: "b", date: today, startMinute: 705 }).slots).toHaveLength(2);
  });
  it("refuses times that have passed and days that have ended", () => {
    expect(no(base, scheduleSession, { sessionId: "a", date: today, startMinute: 660 }, at("12:00")).error).toMatch(/passed/);
    expect(no(base, scheduleSession, { sessionId: "a", date: "2026-11-30", startMinute: 900 }).error).toMatch(/ended/);
  });
  it("keeps to 5-minute steps", () => {
    expect(no(base, scheduleSession, { sessionId: "a", date: today, startMinute: 662 }).error).toMatch(/5-minute/);
  });
  it("refuses closed tasks", () => {
    const closed: Snapshot = { ...base, tasks: [task("t", { closed: { at: "x", day: today, kind: "completed" } })] };
    expect(no(closed, scheduleSession, { sessionId: "a", date: today, startMinute: 660 }).error).toMatch(/closed/);
  });
});

describe("past midnight", () => {
  it("lets a session run past midnight, up to the day end (4:00 AM)", () => {
    const s = go(base, scheduleSession, { sessionId: "b", date: today, startMinute: 23 * 60 + 30 });
    expect(s.slots[0]).toMatchObject({ date: today, startMinute: 1410, endMinute: 1470 });
    expect(no(base, scheduleSession, { sessionId: "b", date: today, startMinute: 27 * 60 + 30 }).error).toMatch(/fit inside its day/);
    expect(no(base, scheduleSession, { sessionId: "b", date: today, startMinute: 3 * 60 }).error).toMatch(/fit inside its day/);
  });
  it("still counts 1 AM as the same day", () => {
    expect(go(base, scheduleSession, { sessionId: "a", date: today, startMinute: 25 * 60 + 30 }, at("01:00", "2026-12-02")).slots).toHaveLength(1);
  });
  it("respects exclusive events early on the next calendar date", () => {
    const snap: Snapshot = { ...base, events: [event("Night shift", 30, 90, { date: "2026-12-02" })] };
    expect(no(snap, scheduleSession, { sessionId: "b", date: today, startMinute: 1425 }).error).toMatch(/Night shift/); // 23:45–00:45 hits 00:30
    expect(go(snap, scheduleSession, { sessionId: "b", date: today, startMinute: 1410 }).slots).toHaveLength(1); // ends 00:30, just touching
  });
  it("an exclusive event can't be saved over a session that runs past midnight", () => {
    const s = go(base, scheduleSession, { sessionId: "b", date: today, startMinute: 1410 });
    const r = no(s, saveEvent, { title: "Night shift", date: "2026-12-02", startMinute: 0, endMinute: 60, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [] });
    expect(r.fields?.overlapPolicy).toMatch(/1 placed session/);
  });
});

describe("placing part of a session in a short gap", () => {
  // A free 30-minute gap at 11:00, between two exclusive events.
  const gap: Snapshot = { ...base, events: [event("Seminar", 600, 660), event("Lunch talk", 690, 750)] };
  it("measures the room from a start time", () => {
    expect(freeMinutesFrom(ctx(gap), { sessionId: "b", date: today, startMinute: 660 }, 60)).toBe(30);
    expect(freeMinutesFrom(ctx(gap), { sessionId: "b", date: today, startMinute: 600 }, 60)).toBe(0); // blocked
    expect(freeMinutesFrom(ctx(gap), { sessionId: "b", date: today, startMinute: 900 }, 60)).toBe(60);
  });
  it("places the part that fits and keeps the rest waiting, so the task total is unchanged", () => {
    const s = go(gap, scheduleSession, { sessionId: "b", date: today, startMinute: 660, minutes: 30 });
    expect(s.slots).toMatchObject([{ sessionId: "b", startMinute: 660, endMinute: 690 }]);
    const own = sessionsOf("t", s.sessions);
    expect(own.find((x) => x.id === "b")!.plannedMinutes).toBe(30);
    expect(own.find((x) => x.seq === 3)).toMatchObject({ plannedMinutes: 30, workedMinutes: 0 });
    expect(estimateMinutes(own)).toBe(45 + 60);
  });
  it("won't make either part shorter than 15 minutes", () => {
    expect(no(gap, scheduleSession, { sessionId: "b", date: today, startMinute: 660, minutes: 10 }).error).toMatch(/15 minutes/);
    expect(no(gap, scheduleSession, { sessionId: "b", date: today, startMinute: 660, minutes: 50 }).error).toMatch(/15 minutes/); // leaves 10
  });
  it("won't split a started session or leave a sliver", () => {
    const started: Snapshot = { ...gap, sessions: gap.sessions.map((x) => (x.id === "b" ? { ...x, workedMinutes: 10 } : x)) };
    expect(no(started, scheduleSession, { sessionId: "b", date: today, startMinute: 660, minutes: 30 }).error).toMatch(/started/);
    expect(no(gap, scheduleSession, { sessionId: "b", date: today, startMinute: 660, minutes: 58 + 0 }).error).toMatch(/5-minute|at least/);
  });
});

describe("resizeSession and unscheduling", () => {
  const placed = go(base, scheduleSession, { sessionId: "a", date: today, startMinute: 660 });
  it("changes the slot and the planned minutes together", () => {
    const s = go(placed, resizeSession, { sessionId: "a", startMinute: 660, endMinute: 720 });
    expect(s.slots[0].endMinute).toBe(720);
    expect(s.sessions.find((x) => x.id === "a")!.plannedMinutes).toBe(60);
  });
  it("can't go below the time already worked", () => {
    const worked: Snapshot = { ...placed, sessions: placed.sessions.map((x) => (x.id === "a" ? { ...x, workedMinutes: 30 } : x)) };
    expect(no(worked, resizeSession, { sessionId: "a", startMinute: 660, endMinute: 680 }).error).toMatch(/30 minutes already worked/);
  });
  it("counts a running clock as time worked, for resizing and for splitting", () => {
    const running = go(placed, startTimer, { sessionId: "a" }, at("11:00"));
    expect(no(running, resizeSession, { sessionId: "a", startMinute: 660, endMinute: 680 }, at("11:30")).error).toMatch(/30 minutes already worked/);
    expect(no(running, scheduleSession, { sessionId: "a", date: today, startMinute: 900, minutes: 15 }, at("11:30")).error).toMatch(/started can't be split/);
  });
  it("unscheduling puts the original length back", () => {
    let s = go(placed, resizeSession, { sessionId: "a", startMinute: 660, endMinute: 750 });
    s = go(s, unscheduleSession, { sessionId: "a" });
    expect(s.slots).toHaveLength(0);
    expect(s.sessions.find((x) => x.id === "a")!.plannedMinutes).toBe(45);
  });
  it("deletes an unworked project session, which only exists while scheduled", () => {
    let s: Snapshot = { ...base, projects: [project("p")] };
    s = go(s, scheduleProjectSession, { projectId: "p", date: today, startMinute: 900 });
    const id = s.sessions.find((x) => x.ownerId === "p")!.id;
    s = go(s, unscheduleSession, { sessionId: id });
    expect(s.sessions.some((x) => x.ownerId === "p")).toBe(false);
  });
  it("refuses while the timer is on the session", () => {
    expect(no({ ...placed, timer: { ...placed.timer, sessionId: "a" } }, unscheduleSession, { sessionId: "a" }).error).toMatch(/timer/);
  });
});

describe("scheduleProjectSession", () => {
  it("creates a 60-minute session for an active project only", () => {
    expect(go({ ...base, projects: [project("p")] }, scheduleProjectSession, { projectId: "p", date: today, startMinute: 900 }).slots[0]).toMatchObject({ startMinute: 900, endMinute: 960 });
    expect(no({ ...base, projects: [project("p", { status: "paused" })] }, scheduleProjectSession, { projectId: "p", date: today, startMinute: 900 }).error).toMatch(/active/);
  });
});

describe("events", () => {
  const input = (extra: Partial<EventInput> = {}): EventInput => ({ title: "Seminar", date: today, startMinute: 600, endMinute: 660, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra });
  it("creates, edits and deletes", () => {
    let s = go(emptySnapshot(), saveEvent, input());
    const id = s.events[0].id;
    s = go(s, saveEvent, { id, ...input({ title: "Seminar 2" }) });
    expect(s.events).toMatchObject([{ id, title: "Seminar 2", rev: 2 }]);
    expect(go(s, deleteEvent, { id }).events).toHaveLength(0);
  });
  it("keeps a location without the spaces around it, clears it when emptied, and refuses one that is too long", () => {
    let s = go(emptySnapshot(), saveEvent, input({ place: " Hall 101 " }));
    expect(s.events[0].place).toBe("Hall 101");
    s = go(s, saveEvent, { id: s.events[0].id, ...input({ place: " " }) });
    expect(s.events[0].place).toBeUndefined();
    expect(no(s, saveEvent, input({ place: "x".repeat(121) })).fields?.place).toMatch(/120 characters/);
  });
  it("won't cover placed sessions when exclusive", () => {
    const s = go(base, scheduleSession, { sessionId: "a", date: "2026-12-08", startMinute: 600 });
    expect(no(s, saveEvent, input({ recurrence: "weekly" })).fields?.overlapPolicy).toMatch(/1 placed session/);
    expect(go(s, saveEvent, input({ recurrence: "weekly", overlapPolicy: "allows-parallel-work" })).events).toHaveLength(3);
  });
  it("checks its fields", () => {
    expect(Object.keys(no(emptySnapshot(), saveEvent, input({ title: "", endMinute: 600 })).fields ?? {}).sort()).toEqual(["endMinute", "title"]);
  });
  it("can stop repeating on a date after its first day", () => {
    const s = go(emptySnapshot(), saveEvent, input({ recurrence: "weekly", repeatUntil: "2026-12-15" }));
    expect(s.events[0].repeatUntil).toBe("2026-12-15");
    expect(no(emptySnapshot(), saveEvent, input({ recurrence: "weekly", repeatUntil: today })).fields?.repeatUntil).toMatch(/after its first day/);
    // A one-off event keeps no end date, and an ended repeat no longer blocks sessions after it.
    expect(go(emptySnapshot(), saveEvent, input({ repeatUntil: "2026-12-15" })).events[0].repeatUntil).toBeUndefined();
    const placed = go(base, scheduleSession, { sessionId: "a", date: "2026-12-15", startMinute: 600 });
    expect(go(placed, saveEvent, input({ recurrence: "weekly", repeatUntil: "2026-12-14" })).events).toHaveLength(3);
  });
});
