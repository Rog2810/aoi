import { describe, expect, it } from "vitest";
import { TABLES } from "../../src/core/changeset";
import { backupFileName, BACKUP_FORMAT, makeBackup, noteBackup, readBackup, replaceAll } from "../../src/core/commands/backup";
import { loadDemoData } from "../../src/core/commands/data";
import { draftPlan, inDraft, startDraft } from "../../src/core/commands/draft";
import { unscheduleSession } from "../../src/core/commands/schedule";
import { startTimer } from "../../src/core/commands/timer";
import type { Snapshot } from "../../src/core/snapshot";
import { emptySnapshot, toRecords } from "../../src/core/snapshot";
import { timerFace } from "../../src/core/timer";
import { at, ok, session, slot, task } from "./helpers";

const stamp = { createdAt: "2026-11-20T12:00:00.000Z", updatedAt: "2026-11-20T12:00:00.000Z", rev: 3 };
const closed = { at: "2026-11-30T09:00:00.000Z", day: "2026-11-30" };

/** One of everything, with every optional field filled in. */
const full: Snapshot = {
  ...emptySnapshot(),
  tasks: [
    task("a", { notes: "Zoë’s “notes” 📚\nline 2", startDate: "2026-11-28", dueTime: "23:59", preferredSessionMinutes: 45, categoryIds: ["c"], tagIds: ["g"], typeId: "y", projectId: "p", classId: "k", assignmentId: "q" }),
    task("b", { parentId: "a", closed: { ...closed, kind: "cancelled" } }),
  ],
  sessions: [
    session("s1", "a", 1, { defaultMinutes: 30, workedMinutes: 12, workedByDay: { "2026-11-30": 12 } }),
    session("s2", "a", 2, { workedMinutes: 25, workedByDay: { "2026-11-30": 25 }, closed: { ...closed, minutes: 25, timerMinutes: 30, by: "idle" } }),
    session("s3", "p", 1, { ownerType: "project" }),
  ],
  slots: [slot("s1", "2026-12-01", 1500, 1530)],
  events: [{ id: "e", ...stamp, title: "Class", notes: "Room 2", place: "Hall 101", date: "2026-12-02", startMinute: 540, endMinute: 600, recurrence: "weekly", repeatUntil: "2027-02-01", overlapPolicy: "exclusive", categoryIds: ["c"], tagIds: [] }],
  projects: [{ id: "p", ...stamp, title: "Portfolio", notes: "n", categoryIds: [], tagIds: ["g"], status: "paused", weeklyTargetMinutes: 120 }],
  reminders: [{ id: "r", ...stamp, title: "Plants", lastDoneDay: "2026-11-29", everyDays: 4, previousDoneDay: "2026-11-25" }],
  missed: [{ id: "m", ...stamp, sessionId: "s1", ownerType: "task", ownerId: "a", date: "2026-11-28", startMinute: 600, endMinute: 630, plannedMinutes: 30 }],
  categories: [{ id: "c", ...stamp, name: "School", color: "slate", order: 1, notes: "n" }],
  tags: [{ id: "g", ...stamp, name: "Reading", order: 1, notes: "n" }],
  taskTypes: [{ id: "y", ...stamp, name: "Essay", notes: "n" }],
  layouts: [{ id: "l", ...stamp, name: "Focus", order: 1, widgets: [{ widget: "timer", x: 0, y: 0, w: 12, h: 16 }] }],
  classes: [{ id: "k", ...stamp, name: "Biology", code: "BIO 101", color: "slate", goal: 85, semester: { season: "fall", year: 2026 }, order: 1, parts: [{ id: "kp", name: "Labs", weight: 25, dropLowest: 1, replacedBy: "kq" }, { id: "kq", name: "Final", weight: 75, dropLowest: 0 }] }],
  assignments: [
    { id: "q", ...stamp, classId: "k", partId: "kp", title: "Lab 1", dueDate: "2026-12-10", grade: { score: 18, outOf: 20, day: "2026-12-12" }, order: 1 },
    { id: "q2", ...stamp, classId: "k", partId: "kp", title: "Lab 2", completedDay: "2026-12-09", excused: true, weight: 9.8, order: 2 },
  ],
  timer: { id: "timer", sessionId: "s1", runningSince: null, bankedSeconds: 720, lastActiveAt: "2026-12-01T11:50:00.000Z" },
  queue: { id: "queue", day: "2026-12-01", skipped: ["s3"], pinnedId: "s1" },
  settings: { id: "settings", dayEndMinute: 180, weekStart: 0, theme: "quiet", mode: "dark", sound: true, layoutId: "l", homeLayoutId: "l", lastBackupAt: null, showClasses: false },
  draft: {
    id: "draft", startedAt: "2026-12-01T09:00:00.000Z",
    sessions: [
      { session: session("s1", "a", 1, { defaultMinutes: 30, workedMinutes: 12 }), slot: { date: "2026-12-03", startMinute: 600, endMinute: 630 }, base: { workedMinutes: 12, defaultMinutes: 30 } },
      { session: session("s4", "a", 3), cutFrom: "s1", removed: true },
    ],
  },
};

const read = (file: string) => {
  const r = readBackup(file);
  if (!r.ok) throw new Error(r.error);
  return r.backup;
};
const problem = (file: unknown) => {
  const r = readBackup(typeof file === "string" ? file : JSON.stringify(file));
  return r.ok ? null : r.error;
};
const parsed = (snap = full): any => JSON.parse(makeBackup(snap, at()));

describe("backup and restore", () => {
  it("brings everything back exactly, into an Aoi with other things in it", () => {
    const other = ok(emptySnapshot(), loadDemoData, undefined);
    const { savedAt, snap } = read(makeBackup(full, at()));
    expect(savedAt).toBe(at().toISOString());
    const restored = ok(other, replaceAll, snap);
    expect(restored).toEqual({ ...full, settings: { ...full.settings, lastBackupAt: savedAt } });
  });
  it("accepts the demo data and an empty Aoi", () => {
    const demo = ok(emptySnapshot(), loadDemoData, undefined);
    expect(toRecords(read(makeBackup(demo, at())).snap).sessions).toEqual(JSON.parse(JSON.stringify(demo.sessions)));
    expect(read(makeBackup(emptySnapshot(), at())).snap.tasks).toEqual([]);
  });
  it("can be undone", () => {
    const demo = ok(emptySnapshot(), loadDemoData, undefined);
    expect(ok(ok(demo, replaceAll, full), replaceAll, demo)).toEqual(demo);
  });
  it("brings back a draft that was open, and removes one that wasn't in the backup", () => {
    const demo = ok(emptySnapshot(), loadDemoData, undefined);
    const drafting = ok(ok(demo, startDraft, undefined), inDraft(unscheduleSession), { sessionId: demo.slots.find((x) => !demo.sessions.find((s) => s.id === x.sessionId)!.closed)!.sessionId });
    const back = ok(demo, replaceAll, read(makeBackup(drafting, at())).snap);
    expect(back.draft).toEqual(JSON.parse(JSON.stringify(drafting.draft)));
    expect(draftPlan({ snap: back, now: at(), newId: () => "x" }).changed.size).toBe(1);
    expect(ok(drafting, replaceAll, read(makeBackup(demo, at())).snap).draft).toBeNull();
  });
  it("saves a running timer as paused, with its time so far, and leaves the real one running", () => {
    const running = ok({ ...full, timer: { ...full.timer, sessionId: null, lastActiveAt: null, bankedSeconds: 0 } }, startTimer, { sessionId: "s1" }, at("12:00"));
    const { snap } = read(makeBackup(running, at("12:10")));
    expect(snap.timer).toMatchObject({ sessionId: "s1", runningSince: null, bankedSeconds: 22 * 60 });
    expect(snap.sessions.find((s) => s.id === "s1")!.workedMinutes).toBe(22);
    expect(timerFace(snap, at("12:00", "2026-12-08")).seconds).toBe(22 * 60);
    expect(running.timer.runningSince).not.toBeNull();
  });
  it("names the file by local date and time, and remembers when", () => {
    expect(backupFileName(at("09:05"))).toBe("aoi-backup-2026-12-01-0905.json");
    const s = ok(full, noteBackup, { at: "2026-12-01T10:00:00.000Z" });
    expect(s.settings).toEqual({ ...full.settings, lastBackupAt: "2026-12-01T10:00:00.000Z" });
  });
});

describe("checking a backup file", () => {
  it("turns away files that aren't backups", () => {
    for (const f of ["", "hello", "null", "[]", "{}", '{"app":"other","format":1}', makeBackup(full, at()).slice(0, -40)]) expect(problem(f)).toMatch(/isn’t an Aoi backup/);
  });
  it("asks for an update when the file is from a newer Aoi", () => {
    expect(problem({ ...parsed(), format: BACKUP_FORMAT + 1 })).toMatch(/newer version/);
  });
  it("reads one from before a table existed", () => {
    const f = parsed();
    delete f.data.layouts;
    expect(problem(f)).toBeNull();
  });
  it("reads one from before Classes, and shows Classes then", () => {
    const f = parsed();
    delete f.data.classes;
    delete f.data.assignments;
    delete f.data.meta[2].showClasses;
    const { snap } = read(JSON.stringify(f));
    expect(snap.settings.showClasses).toBe(true);
    expect([snap.classes, snap.assignments]).toEqual([[], []]);
  });
  it("has one of every table to test with", () => {
    for (const t of TABLES) expect(parsed().data[t].length, t).toBeGreaterThan(0);
  });
  it("notices any field with the wrong kind of value, and says where", () => {
    for (const t of TABLES) {
      parsed().data[t].forEach((record: object, i: number) => {
        for (const field of Object.keys(record)) {
          const f = parsed();
          f.data[t][i][field] = { wrong: true };
          expect(problem(f), `${t} ${i} ${field}`).toMatch(new RegExp(`damaged.* ${i + 1}, (${field}|id)\\)`));
        }
      });
    }
  });
  it("notices missing fields, impossible values and records that aren't records", () => {
    const broken: [string, (d: any) => void][] = [
      ["Task 1, dueDate", (d) => delete d.tasks[0].dueDate],
      ["Task 1, dueDate", (d) => (d.tasks[0].dueDate = "2026-02-31")],
      ["Task 1, startDate", (d) => (d.tasks[0].startDate = "soon")],
      ["Task 1, dueTime", (d) => (d.tasks[0].dueTime = "25:00")],
      ["Task 2, closed", (d) => (d.tasks[1].closed.kind = "lost")],
      ["Session 1, workedByDay", (d) => (d.sessions[0].workedByDay = { someday: 5 })],
      ["Event 1, startMinute", (d) => (d.events[0].startMinute = null)],
      ["Category 1, color", (d) => (d.categories[0].color = "neon")],
      ["Layout 1, widgets", (d) => (d.layouts[0].widgets[0].w = 99)],
      ["Class 1, parts", (d) => delete d.classes[0].parts[0].weight],
      ["Class 1, semester", (d) => (d.classes[0].semester.season = "autumn")],
      ["Assignment 1, grade", (d) => (d.assignments[0].grade.outOf = 0)],
      ["Setting 3, dayEndMinute", (d) => (d.meta[2].dayEndMinute = 5000)],
      ["Setting 4, sessions", (d) => (d.meta[3].sessions[0].slot.date = "someday")],
      ["Setting 4, sessions", (d) => delete d.meta[3].sessions[1].session.ownerId],
      ["Setting 1, id", (d) => (d.meta[0].id = "constructor")],
      ["Tag 1", (d) => (d.tags[0] = "Reading")],
      ["Reminder", (d) => (d.reminders = {})],
      ["Task 2 is there twice", (d) => (d.tasks[1].id = "a")],
      ["Scheduled time 2 is there twice", (d) => d.slots.push({ ...d.slots[0], id: "other" })],
    ];
    for (const [where, damage] of broken) {
      const f = parsed();
      damage(f.data);
      expect(problem(f)).toBe(`That backup is damaged, so it can’t be restored (${where}).`);
    }
  });
});
