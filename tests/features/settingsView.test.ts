// tests/features/settingsView.test.ts
import { describe, expect, it } from "vitest";
import type { CalendarEvent, Category } from "../../src/core/model";
import { emptySnapshot, type Snapshot } from "../../src/core/snapshot";
import { dataCounts, labelDetail, momentText, sortedLabels, usesText, syncText } from "../../src/features/settings/view";
import { session, task } from "../core/helpers";

const today = "2026-12-03";
const stamp = { createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", rev: 1 };
const cat = (id: string, order: number): Category => ({ id, ...stamp, name: id, color: "slate", order });
const event = (id: string, extra: Partial<CalendarEvent>): CalendarEvent => ({
  id, ...stamp, title: id, date: today, startMinute: 540, endMinute: 600, recurrence: "never", overlapPolicy: "exclusive", categoryIds: [], tagIds: [], ...extra,
});
const closed = (day: string) => ({ at: "", day, kind: "completed" as const });

describe("settings view", () => {
  it("sorts categories by their order and task types A–Z", () => {
    const s: Snapshot = { ...emptySnapshot(), categories: [cat("b", 2), cat("a", 1)], taskTypes: [{ id: "z", ...stamp, name: "Zebra" }, { id: "y", ...stamp, name: "Apple" }] };
    expect(sortedLabels(s, "category").map((c) => c.id)).toEqual(["a", "b"]);
    expect(sortedLabels(s, "type").map((c) => c.id)).toEqual(["y", "z"]);
  });
  it("counts what's in Aoi, with all kinds of label together", () => {
    const s: Snapshot = { ...emptySnapshot(), tasks: [task("a")], sessions: [session("s", "a", 1), session("s2", "a", 2)], categories: [cat("a", 1)], taskTypes: [{ id: "z", ...stamp, name: "Zebra" }] };
    expect(Object.fromEntries(dataCounts(s))).toEqual({ Tasks: 1, Events: 0, Sessions: 2, Reminders: 0, Projects: 0, Classes: 0, Labels: 2 });
  });
  it("shows a stored moment in local time", () => {
    expect(momentText(new Date(2026, 11, 3, 9, 5).toISOString())).toMatch(/2026.*, 09:05$/);
  });
  it("describes how much a label is used", () => {
    expect(usesText({ tasks: 9, events: 1, projects: 0 })).toBe("9 tasks · 1 event");
    expect(usesText({ tasks: 0, events: 0, projects: 0 })).toBe("Not used");
  });
  it("counts open, done, upcoming and past for a category, and lists what's coming up", () => {
    const s: Snapshot = {
      ...emptySnapshot(),
      categories: [cat("school", 1)],
      tasks: [
        task("late", { title: "Late essay", dueDate: "2026-12-01", categoryIds: ["school"] }),
        task("soon", { title: "Report", dueDate: "2026-12-05", categoryIds: ["school"] }),
        task("done", { categoryIds: ["school"], closed: closed("2026-11-28") }),
      ],
      events: [event("lecture", { date: "2026-11-05", recurrence: "weekly", categoryIds: ["school"] }), event("old", { date: "2026-11-01", categoryIds: ["school"] })],
    };
    const d = labelDetail(s, "category", "school", today, 0);
    expect(d.stats.map((x) => x.value)).toEqual(["2", "1", "1", "1"]);
    expect(d.upcoming.map((x) => [x.title, x.date, x.overdue])).toEqual([["Late essay", "2026-12-01", true], ["lecture", "2026-12-03", false], ["Report", "2026-12-05", false]]);
  });
  it("gives task types average time and sessions per finished task", () => {
    const s: Snapshot = {
      ...emptySnapshot(),
      tasks: [task("a", { typeId: "lab", closed: closed("2026-11-20") }), task("b", { typeId: "lab", closed: closed("2026-11-25") })],
      sessions: [
        session("a1", "a", 1, { closed: { at: "", day: "2026-11-20", minutes: 60, by: "user" } }),
        session("a2", "a", 2, { closed: { at: "", day: "2026-11-20", minutes: 60, by: "user" } }),
        session("b1", "b", 1, { closed: { at: "", day: "2026-11-25", minutes: 62, by: "user" } }),
        session("b2", "b", 2, { closed: { at: "", day: "2026-11-25", minutes: 0, by: "task" } }), // dropped, not worked
      ],
    };
    expect(labelDetail(s, "type", "lab", today, 0).stats.map((x) => x.value)).toEqual(["0", "2", "1 h 31", "1.5"]);
    expect(labelDetail(emptySnapshot(), "type", "lab", today, 0).stats.map((x) => x.value)).toEqual(["0", "0", null, null]);
  });
});

describe("syncText", () => {
  const on = { available: true, account: "a@b.c", offline: false, problem: null, lastSyncedAt: null };
  it("says what matters most first", () => {
    expect(syncText({ ...on, available: false })).toMatch(/Not set up/);
    expect(syncText({ ...on, offline: true, problem: "Sign in again." })).toBe("Sign in again.");
    expect(syncText({ ...on, offline: true })).toBe("No connection. Changes are kept here and sent later.");
    expect(syncText(on)).toBe("Signed in as a@b.c. Syncing for the first time…");
  });
});
