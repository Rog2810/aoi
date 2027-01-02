import { describe, expect, it } from "vitest";
import { cancelTask, deleteTask } from "../../src/core/commands/tasks";
import type { Category, MissedSession, Project, Session } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { minutesWorked } from "../../src/core/worked";
import {
  blockLabel, categoryLooks, categoryTimes, firstWeek, groupTimes, lifetime, moveSpot, NO_GROUP, sessionText, shortTime, tagLooks, timeAxis, weekReport,
} from "../../src/features/report/view";
import { ok, session, task } from "../core/helpers";

const today = "2026-12-10"; // a Thursday
const monday = "2026-12-07";
const stamp = { createdAt: "2026-11-01T12:00:00.000Z", updatedAt: "2026-11-01T12:00:00.000Z", rev: 1 };
const category = (id: string, order: number, name = id): Category => ({ id, ...stamp, name, color: "slate", order });
const missed = (id: string, ownerId: string, date: string): MissedSession => ({ id, ...stamp, sessionId: id, ownerType: "task", ownerId, date, startMinute: 600, endMinute: 630, plannedMinutes: 30 });
/** A session finished on a day, at a time of that day. */
const done = (id: string, ownerId: string, day: string, minutes: number, time = "12:00", extra: Partial<Session> = {}): Session =>
  session(id, ownerId, 1, { workedMinutes: minutes, workedByDay: { [day]: minutes }, closed: { at: `${day}T${time}:00.000Z`, day, minutes, by: "user" }, ...extra });
const snap = (parts: Partial<Snapshot>): Snapshot => ({ ...emptySnapshot(), ...parts });
const report = (s: Snapshot, from = monday, filter: string | null = null) => weekReport(s, from, today, filter);

const cats = [category("school", 1), category("work", 2)];
const tasks = [task("essay", { categoryIds: ["school"] }), task("shift", { categoryIds: ["work"] }), task("photos")];

describe("the week's days", () => {
  it("keeps sessions apart, in the order they were finished, and marks today", () => {
    const { days } = report(snap({ tasks, sessions: [done("b", "essay", monday, 60, "15:00"), done("a", "essay", monday, 30, "09:00"), done("c", "shift", today, 20)] }));
    expect(days.map((d) => d.minutes)).toEqual([90, 0, 0, 20, 0, 0, 0]);
    expect(days[0].blocks.map((b) => b.sessionId)).toEqual(["a", "b"]);
    expect(days.findIndex((d) => d.isToday)).toBe(3);
  });

  it("splits a session worked across two days, and puts the part carried over last", () => {
    const carried = done("late", "essay", "2026-12-08", 75, "10:00", { workedByDay: { [monday]: 45, "2026-12-08": 30 } });
    const r = report(snap({ tasks, sessions: [carried, done("evening", "shift", monday, 20, "22:00")] }));
    expect(r.days[0].blocks.map((b) => [b.sessionId, b.minutes])).toEqual([["evening", 20], ["late", 45]]);
    expect(r.days[1].blocks.map((b) => [b.minutes, b.sessionMinutes])).toEqual([[30, 75]]);
    expect(r.week).toMatchObject({ minutes: 95, finished: 2, sessionAverage: 48 }); // two sessions, not three
  });

  it("starts the week on the user's day", () => {
    const s = snap({ tasks, sessions: [done("a", "essay", "2026-12-06", 30)] }); // a Sunday
    expect(firstWeek({ ...s, settings: { ...s.settings, weekStart: 0 } })).toBe("2026-12-06");
    expect(firstWeek({ ...s, settings: { ...s.settings, weekStart: 1 } })).toBe("2026-11-30");
    expect(firstWeek(snap({}))).toBeNull();
  });

  it("agrees with the minutes shown in the top bar", () => {
    const s = snap({ tasks, sessions: [done("a", "essay", monday, 30), session("open", "shift", 1, { workedMinutes: 12, workedByDay: { [today]: 12 } })] });
    expect(report(s).week.minutes).toBe(minutesWorked(s, monday, 7));
    expect(report(s).days[3].blocks[0].finished).toBe(false);
  });
});

describe("averages and totals", () => {
  const sessions = [done("old", "essay", "2026-12-01", 100), done("a", "essay", monday, 60), done("b", "shift", "2026-12-09", 20)];

  it("counts days off as zero and leaves out days still to come", () => {
    const r = report(snap({ tasks, sessions }));
    expect(r.week.dailyAverage).toBe(20); // 80 minutes over Monday to Thursday
    expect(r.all.dailyAverage).toBe(18); // 180 minutes over December 1 to 10
    expect(r.days.map((d) => d.counted)).toEqual([true, true, true, true, false, false, false]);
  });

  it("leaves out the days before anything was ever worked", () => {
    const r = report(snap({ tasks, sessions }), "2026-11-30");
    expect(r.days.map((d) => d.counted)).toEqual([false, true, true, true, true, true, true]);
    expect(r.week.dailyAverage).toBe(17);
  });

  it("finds the best day, the earlier one on a tie", () => {
    const r = report(snap({ tasks, sessions: [done("a", "essay", "2026-12-09", 40), done("b", "essay", "2026-12-08", 40)] }));
    expect(r.week.best).toEqual({ date: "2026-12-08", minutes: 40 });
  });

  it("counts only sessions finished in the timer as finished, but all of the time", () => {
    const s = snap({ tasks, sessions: [done("a", "essay", monday, 30), done("idle", "essay", monday, 10, "13:00", { closed: { at: `${monday}T13:00:00.000Z`, day: monday, minutes: 10, by: "idle" } })] });
    expect(report(s).week).toMatchObject({ finished: 1, minutes: 40, sessionAverage: 20 });
  });

  it("counts missed sessions on the day they were missed", () => {
    const r = report(snap({ tasks, missed: [missed("m1", "essay", monday), missed("m2", "shift", "2026-12-01")] }));
    expect([r.week.missed, r.all.missed]).toEqual([1, 2]);
  });

  it("has no averages or best day when nothing was ever worked", () => {
    expect(report(snap({}))).toMatchObject({ week: { minutes: 0, dailyAverage: null, sessionAverage: null, best: null }, all: { dailyAverage: null } });
  });

  it("shows an empty week as zero, next to all time", () => {
    const r = report(snap({ tasks, sessions: [done("old", "essay", "2026-11-25", 50)] }));
    expect(r.week).toMatchObject({ minutes: 0, dailyAverage: 0, sessionAverage: null, best: null });
    expect(r.all.minutes).toBe(50);
  });
});

describe("categories", () => {
  const both = task("both", { categoryIds: ["work", "school"] });
  const project = { id: "site", ...stamp, title: "Website", categoryIds: ["school"], tagIds: [], status: "active" } as Project;
  const s = snap({
    categories: cats, tasks: [...tasks, both], projects: [project],
    sessions: [
      done("a", "essay", monday, 60), done("b", "both", monday, 30), done("c", "photos", monday, 15),
      done("p", "site", "2026-12-08", 40, "12:00", { ownerType: "project" }),
    ],
    missed: [missed("m", "shift", monday)],
  });

  it("counts a task with two under its first, so the categories add up to the total", () => {
    const times = categoryTimes(s, monday);
    expect(times).toEqual([{ id: "school", minutes: 100 }, { id: "work", minutes: 30 }, { id: NO_GROUP, minutes: 15 }]);
    expect(times.reduce((n, t) => n + t.minutes, 0)).toBe(report(s).week.minutes);
  });

  it("shows one category on its own, project sessions included", () => {
    const r = report(s, monday, "school");
    expect(r.days.slice(0, 2).map((d) => d.blocks.map((b) => b.title))).toEqual([["essay"], ["Website"]]);
    expect(r.week).toMatchObject({ minutes: 100, finished: 2, missed: 0 });
    expect(report(s, monday, "work").week).toMatchObject({ minutes: 30, missed: 1 });
    expect(report(s, monday, NO_GROUP).week.minutes).toBe(15);
  });

  it("averages a category over the same days as everything", () => {
    expect(report(s, monday, "school").week.dailyAverage).toBe(25); // 100 minutes over four days, also the days without school work
  });

  it("moves on to the second category, or none, when the first is deleted", () => {
    const gone = { ...s, categories: [cats[0]] };
    expect(categoryTimes(gone, monday)).toEqual([{ id: "school", minutes: 130 }, { id: NO_GROUP, minutes: 15 }]);
  });

  it("lists a category without time, but no category only when it has been used", () => {
    expect(categoryTimes(snap({ categories: cats }), monday)).toEqual([{ id: "school", minutes: 0 }, { id: "work", minutes: 0 }]);
  });

  it("gives each one different letters", () => {
    const looks = categoryLooks([category("1", 1, "School"), category("2", 2, "Science"), category("3", 3, "S"), category("4", 4, "🎨 Art"), category("5", 5, "🎨")]);
    expect([...looks.values()].map((l) => l.code)).toEqual(["SC", "SI", "S3", "AR", "5", "–"]);
  });
});

describe("tags", () => {
  const tag = (id: string, order: number) => ({ id, ...stamp, name: id, order });
  const s = snap({
    tags: [tag("reading", 1), tag("focus", 2), tag("unused", 3)],
    tasks: [task("both", { tagIds: ["focus", "reading"] }), task("read", { tagIds: ["reading", "deleted"] }), task("plain")],
    sessions: [done("a", "both", monday, 30), done("b", "read", monday, 20), done("c", "plain", "2026-12-08", 10), done("old", "both", "2026-12-01", 60)],
    missed: [missed("m", "both", monday)],
  });
  const byTag = (filter: string | null) => weekReport(s, monday, today, filter, "tags");

  it("counts a task in full under each of its tags, but once in the total", () => {
    expect(groupTimes(s, monday, "tags")).toEqual([{ id: "reading", minutes: 50 }, { id: "focus", minutes: 30 }, { id: "unused", minutes: 0 }, { id: NO_GROUP, minutes: 10 }]);
    expect(byTag(null).week.minutes).toBe(60);
  });

  it("shows one tag on its own, in that tag's colour", () => {
    expect(byTag("reading").week).toMatchObject({ minutes: 50, finished: 2, missed: 1 });
    expect(byTag("reading").days[0].blocks.map((b) => b.group)).toEqual(["reading", "reading"]);
    expect(byTag(NO_GROUP).week.minutes).toBe(10);
    expect(lifetime(s, today, "focus", "tags")).toMatchObject({ daysWorked: 2, bestWeek: { from: "2026-11-30", minutes: 60 } });
  });

  it("colours a block by its first tag when everything shows, and names the tags that still exist", () => {
    const blocks = byTag(null).days.flatMap((d) => d.blocks);
    expect(blocks.map((b) => [b.group, b.groupNames])).toEqual([["focus", "focus, reading"], ["reading", "reading"], [NO_GROUP, "No tag"]]);
  });

  it("gives each tag a colour and letters, the colours repeating after eight", () => {
    const looks = tagLooks(Array.from({ length: 9 }, (_, i) => tag(`tag ${i}`, i)));
    const all = [...looks.values()].slice(0, 9);
    expect(all[8].color).toBe(all[0].color);
    expect(new Set(all.slice(0, 8).map((l) => l.color)).size).toBe(8);
    expect(new Set(all.map((l) => l.code)).size).toBe(9);
    expect(looks.get(NO_GROUP)?.name).toBe("No tag");
  });
});

describe("all-time stats", () => {
  const sessions = [done("old", "essay", "2026-12-01", 100), done("a", "essay", monday, 60), done("b", "shift", monday, 20), done("c", "shift", "2026-12-09", 20)];
  const s = snap({ categories: cats, tasks, sessions });

  it("says when it began, the days worked, and the best week, the earlier one on a tie", () => {
    expect(lifetime(s, today, null)).toEqual({ since: "2026-12-01", days: 10, daysWorked: 3, bestWeek: { from: "2026-11-30", minutes: 100 } });
  });

  it("counts one category's work from the same first day as everything", () => {
    expect(lifetime(s, today, "work")).toEqual({ since: "2026-12-01", days: 10, daysWorked: 2, bestWeek: { from: monday, minutes: 40 } });
  });

  it("adds the categories up to the all-time total", () => {
    const times = categoryTimes(s, null);
    expect(times).toEqual([{ id: "school", minutes: 160 }, { id: "work", minutes: 40 }]);
    expect(times.reduce((n, t) => n + t.minutes, 0)).toBe(report(s).all.minutes);
  });

  it("is empty when nothing was ever worked", () => {
    expect(lifetime(snap({}), today, null)).toEqual({ since: null, days: 0, daysWorked: 0, bestWeek: null });
  });
});

describe("closed and deleted tasks", () => {
  const s = snap({ tasks, sessions: [done("a", "essay", "2026-12-01", 60)] });
  it("keeps the time of a cancelled task", () => {
    expect(report(ok(s, cancelTask, { taskId: "essay" }), "2026-11-30").week.minutes).toBe(60);
  });
  it("drops the time of a deleted task with its sessions", () => {
    expect(report(ok(s, deleteTask, { taskId: "essay" }), "2026-11-30").week.minutes).toBe(0);
  });
  it("still counts a session whose task is missing", () => {
    const r = report(snap({ sessions: [done("a", "gone", monday, 25)] }));
    expect(r.days[0].blocks[0]).toMatchObject({ title: "Deleted task", group: NO_GROUP, minutes: 25 });
  });
});

describe("the chart", () => {
  it("keeps the time axis to five even steps", () => {
    expect(timeAxis(0)).toEqual({ top: 60, ticks: [0, 15, 30, 45, 60] });
    expect(timeAxis(155).ticks).toEqual([0, 60, 120, 180]);
    expect(timeAxis(150).ticks).toEqual([0, 30, 60, 90, 120, 150]);
    expect(timeAxis(20 * 60).ticks).toEqual([0, 240, 480, 720, 960, 1200]);
    for (let m = 1; m <= 24 * 60; m += 7) {
      const { top, ticks } = timeAxis(m);
      expect(top >= m && ticks.length <= 6, String(m)).toBe(true);
    }
  });

  it("moves between blocks with the arrow keys, past days without work", () => {
    const { days } = report(snap({ tasks, sessions: [done("a", "essay", monday, 30, "09:00"), done("b", "essay", monday, 30, "10:00"), done("c", "shift", "2026-12-09", 30)] }));
    const a = { date: monday, sessionId: "a" };
    const b = { date: monday, sessionId: "b" };
    const c = { date: "2026-12-09", sessionId: "c" };
    expect(moveSpot(days, a, "ArrowUp")).toEqual(b);
    expect(moveSpot(days, b, "ArrowUp")).toBeNull();
    expect(moveSpot(days, b, "ArrowDown")).toEqual(a);
    expect(moveSpot(days, b, "ArrowRight")).toEqual(c);
    expect(moveSpot(days, c, "ArrowLeft")).toEqual(a);
    expect(moveSpot(days, c, "ArrowRight")).toBeNull();
    expect(moveSpot(days, b, "Home")).toEqual(a);
    expect(moveSpot(days, a, "End")).toEqual(c);
    expect(moveSpot(days, a, "x")).toBeNull();
    expect(moveSpot(days, { date: monday, sessionId: "gone" }, "End")).toBeNull();
  });

  it("writes times briefly, and a block in full", () => {
    expect([0, 45, 60, 65, 150].map(shortTime)).toEqual(["0m", "45m", "1h", "1h 05", "2h 30"]);
    const block = { sessionId: "a", title: "Essay", number: 2, minutes: 45, sessionMinutes: 45, finished: true, group: "school", groups: ["school"], groupNames: "School, Work" };
    expect(blockLabel(block, monday)).toMatch(/: 45 min, Essay\. Session 2\. School, Work\.$/);
    expect(sessionText({ ...block, finished: false })).toBe("Session 2, not finished yet");
    expect(sessionText({ ...block, sessionMinutes: 75 })).toBe("Session 2, 45 of 75 min (the rest on another day)");
  });
});
