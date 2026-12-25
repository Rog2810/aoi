import { describe, expect, it } from "vitest";
import { isWaitingForGrade } from "../../src/core/classWork";
import { brokenLinks, clearAllData, loadDemoData } from "../../src/core/commands/data";
import { updateSettings } from "../../src/core/commands/settings";
import { average, gradebooks, isArchived, neededOn, placed, weightTotal } from "../../src/core/grades";
import { emptySnapshot } from "../../src/core/snapshot";
import { at, err, ok } from "./helpers";

describe("demo data", () => {
  it("loads into an empty Aoi, dated from today", () => {
    const s = ok(emptySnapshot(), loadDemoData, undefined, at("10:00"));
    expect(s.tasks.length).toBeGreaterThan(5);
    expect(s.tasks.find((t) => t.id === "demo-t3")?.dueDate).toBe("2026-12-01");
    // every slot points at a real session, at most one slot each
    const ids = new Set(s.sessions.map((x) => x.id));
    expect(s.slots.every((x) => ids.has(x.sessionId))).toBe(true);
    expect(new Set(s.slots.map((x) => x.sessionId)).size).toBe(s.slots.length);
  });
  it("has a class part of the way through, with work linked to it", () => {
    const s = ok(emptySnapshot(), loadDemoData, undefined, at("10:00"));
    const [book, last] = gradebooks(s);
    expect(weightTotal(book.parts)).toBe(100);
    expect(placed(book)).toHaveLength(s.assignments.filter((a) => a.classId === book.id).length); // each one is in a part that exists
    expect([book, last].map((b) => [b.semester, isArchived(b)])).toEqual([[{ season: "fall", year: 2026 }, false], [{ season: "summer", year: 2026 }, true]]);
    expect(brokenLinks(s).tasks).toBe(0);
    // 84.6% so far, and a goal that still depends on the final: it takes 70% there to finish with 80%.
    expect(average(book)).toBeCloseTo(84.57, 2);
    expect(neededOn(book, "demo-final", book.goal!)).toEqual({ kind: "need", percent: 70 });
    expect(s.assignments.filter((a) => isWaitingForGrade(s, a, "2026-12-01")).map((a) => a.title)).toEqual(["Quiz 3"]);
    // A linked task is due when its assignment is, and nothing is graded before it was due.
    const byId = new Map(s.assignments.map((a) => [a.id, a]));
    for (const t of s.tasks) if (t.assignmentId) expect(t.dueDate <= byId.get(t.assignmentId)!.dueDate!).toBe(true);
    for (const a of s.assignments) if (a.grade) expect(a.grade.day > a.dueDate! && a.grade.day <= "2026-12-01").toBe(true);
  });
  it("refuses to mix with existing data", () => {
    const s = ok(emptySnapshot(), loadDemoData, undefined);
    expect(err(s, loadDemoData, undefined).error).toMatch(/empty/);
  });
  it("clearing removes everything but keeps settings", () => {
    let s = ok(emptySnapshot(), updateSettings, { weekStart: 0 });
    s = ok(s, loadDemoData, undefined);
    s = ok(s, clearAllData, undefined);
    expect(s.tasks.length + s.sessions.length + s.slots.length + s.events.length + s.reminders.length + s.classes.length + s.assignments.length).toBe(0);
    expect(s.settings.weekStart).toBe(0);
  });
});

describe("settings", () => {
  it("only accepts a day end between midnight and noon", () => {
    expect(err(emptySnapshot(), updateSettings, { dayEndMinute: 13 * 60 }).fields?.dayEndMinute).toBeDefined();
    expect(ok(emptySnapshot(), updateSettings, { dayEndMinute: 0 }).settings.dayEndMinute).toBe(0);
  });
});
